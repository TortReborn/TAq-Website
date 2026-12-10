"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildExchangeStoreFromRanged,
  combineRangedEventData,
  type ExchangeStore,
  type HistoryBounds,
  type ParsedSnapshot,
  type RangedExchangeEventData,
} from "@/lib/history-data";
import { mapError, mapTime, timedFetch } from "@/lib/map-logger";
import { isReconstructed, RECONSTRUCTION_END } from "@/lib/reconstruction";

export const HISTORY_CELL_MS = 90 * 24 * 60 * 60 * 1000;
const CELL_EPOCH_MS = Date.UTC(2018, 0, 1);
const MAX_RESIDENT_CELLS = 6;
const EVENTS_DATA_VERSION = 2;
const RETRY_DELAY_MS = 2000;

export function historyCellStart(ms: number): number {
  return CELL_EPOCH_MS + Math.floor((ms - CELL_EPOCH_MS) / HISTORY_CELL_MS) * HISTORY_CELL_MS;
}

type HistoryMetadata = Pick<HistoryBounds, 'gaps' | 'initialOwners'>;
type HistoryCell = { data: RangedExchangeEventData; store: ExchangeStore };
type SnapshotRequest = { ms: number; promise: Promise<ParsedSnapshot | null> };

export function useMapHistoryData() {
  const [range, setRange] = useState<HistoryBounds | null>(null);
  const [metadata, setMetadata] = useState<HistoryMetadata | null>(null);
  const [snapshot, setSnapshot] = useState<ParsedSnapshot | null>(null);
  const [cells, setCells] = useState<ReadonlyMap<number, HistoryCell>>(() => new Map());
  const [archiveProgress, setArchiveProgress] = useState<number>();
  const controllerRef = useRef<AbortController | null>(null);
  const rangeRequest = useRef<Promise<HistoryBounds | null> | null>(null);
  const metadataRequest = useRef<Promise<HistoryMetadata | null> | null>(null);
  const snapshotRequest = useRef<SnapshotRequest | null>(null);
  const chunkRequests = useRef(new Map<number, Promise<RangedExchangeEventData>>());
  const cellRequests = useRef(new Map<number, Promise<void>>());
  const recentCells = useRef(new Map<number, HistoryCell>());
  const retryAfter = useRef(new Map<number, number>());
  const archiveRequest = useRef<Promise<ExchangeStore | null> | null>(null);

  const getSignal = useCallback(() => {
    if (!controllerRef.current || controllerRef.current.signal.aborted) {
      controllerRef.current = new AbortController();
    }
    return controllerRef.current.signal;
  }, []);

  const loadRange = useCallback(() => {
    if (rangeRequest.current) return rangeRequest.current;
    const signal = getSignal();
    const request = timedFetch('bounds', '/api/map-history/bounds?part=range', { signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: HistoryBounds = await response.json();
        if (!Number.isFinite(Date.parse(data.earliest)) || !Number.isFinite(Date.parse(data.latest))) {
          throw new Error('Invalid history bounds');
        }
        if (signal.aborted) return null;
        setRange(data);
        return data;
      })
      .catch(error => {
        if (rangeRequest.current === request) rangeRequest.current = null;
        if (!signal.aborted) mapError('bounds', 'Failed to load history bounds', error);
        return null;
      });
    rangeRequest.current = request;
    return request;
  }, [getSignal]);

  const loadMetadata = useCallback(() => {
    if (metadataRequest.current) return metadataRequest.current;
    const signal = getSignal();
    const request = timedFetch('bounds', '/api/map-history/bounds?part=metadata', { signal, priority: 'low' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: HistoryMetadata = await response.json();
        if (signal.aborted) return null;
        setMetadata(data);
        return data;
      })
      .catch(error => {
        if (metadataRequest.current === request) metadataRequest.current = null;
        if (!signal.aborted) mapError('bounds', 'Failed to load history metadata', error);
        return null;
      });
    metadataRequest.current = request;
    return request;
  }, [getSignal]);

  const preloadSnapshot = useCallback((timestamp: Date) => {
    if (isReconstructed(timestamp)) return;
    const ms = timestamp.getTime();
    if (snapshotRequest.current?.ms === ms) return;
    const signal = getSignal();
    const promise = timedFetch(
      'snapshot', `/api/map-history/snapshot?timestamp=${timestamp.toISOString()}`, { signal },
    ).then(async (response) => {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (Date.parse(data.timestamp) !== ms || !data.territories) return null;
      return { timestamp, territories: data.territories };
    }).catch(error => {
      if (!signal.aborted) mapError('snapshot', 'Failed to load historical snapshot', error);
      return null;
    });
    snapshotRequest.current = { ms, promise };
    void promise.then(result => {
      if (!signal.aborted && snapshotRequest.current?.promise === promise) setSnapshot(result);
    });
  }, [getSignal]);

  const fetchChunk = useCallback((start: number, priority?: 'low') => {
    const cached = recentCells.current.get(start);
    if (cached) return Promise.resolve(cached.data);
    const pending = chunkRequests.current.get(start);
    if (pending) return pending;

    const signal = getSignal();
    const from = new Date(start).toISOString();
    const to = new Date(start + HISTORY_CELL_MS).toISOString();
    const request: Promise<RangedExchangeEventData> = timedFetch(
      'events', `/api/map-history/events?start=${from}&end=${to}&dv=${EVENTS_DATA_VERSION}`,
      { signal, priority },
    ).then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    }).finally(() => {
      if (chunkRequests.current.get(start) === request) chunkRequests.current.delete(start);
    });
    chunkRequests.current.set(start, request);
    return request;
  }, [getSignal]);

  const loadCell = useCallback((start: number, priority?: 'low') => {
    const cached = recentCells.current.get(start);
    if (cached) {
      recentCells.current.delete(start);
      recentCells.current.set(start, cached);
      return;
    }
    if (cellRequests.current.has(start) || (retryAfter.current.get(start) ?? 0) > Date.now()) return;

    const signal = getSignal();
    const request = fetchChunk(start, priority).then(data => {
      if (signal.aborted) return;
      const done = mapTime('store', 'index history cell');
      const store = buildExchangeStoreFromRanged(data, start);
      done({ events: data.events.length });
      recentCells.current.set(start, { data, store });
      while (recentCells.current.size > MAX_RESIDENT_CELLS) {
        const oldest = recentCells.current.keys().next().value!;
        recentCells.current.delete(oldest);
      }
      retryAfter.current.delete(start);
      setCells(new Map(recentCells.current));
    }).catch(error => {
      if (signal.aborted) return;
      retryAfter.current.set(start, Date.now() + RETRY_DELAY_MS);
      mapError('events', 'Failed to load history cell', error);
    }).finally(() => {
      if (cellRequests.current.get(start) === request) cellRequests.current.delete(start);
    });
    cellRequests.current.set(start, request);
  }, [fetchChunk, getSignal]);

  const hasCell = useCallback((start: number) => recentCells.current.has(start), []);

  const ensureExchangeData = useCallback(() => {
    if (archiveRequest.current) return archiveRequest.current;
    const signal = getSignal();
    let complete = false;
    const request = (async () => {
      const bounds = await loadRange();
      if (!bounds || signal.aborted) return null;
      const start = historyCellStart(Math.max(
        Date.parse(bounds.recordedFrom ?? bounds.earliest), RECONSTRUCTION_END.getTime(),
      ));
      const end = historyCellStart(Date.parse(bounds.latest));
      const total = Math.max(0, (end - start) / HISTORY_CELL_MS + 1);
      const chunks: RangedExchangeEventData[] = [];
      const concurrency = 4;
      setArchiveProgress(0);
      for (let i = 0; i < total && !signal.aborted; i += concurrency) {
        const batch = await Promise.allSettled(Array.from(
          { length: Math.min(concurrency, total - i) },
          (_, j) => fetchChunk(start + (i + j) * HISTORY_CELL_MS),
        ));
        if (signal.aborted) return null;
        for (const result of batch) {
          if (result.status === 'fulfilled') chunks.push(result.value);
          else mapError('events', 'Failed to load archive cell', result.reason);
        }
        setArchiveProgress(Math.min(total, i + concurrency) / total);
      }
      if (!chunks.length || signal.aborted) return null;
      complete = chunks.length === total;
      return buildExchangeStoreFromRanged(combineRangedEventData(chunks));
    })().catch(error => {
      if (!signal.aborted) mapError('events', 'Failed to load full exchange history', error);
      return null;
    }).then(result => {
      if ((!result || !complete) && archiveRequest.current === request) archiveRequest.current = null;
      return result;
    });
    archiveRequest.current = request;
    return request;
  }, [fetchChunk, getSignal, loadRange]);

  const cancelRequests = useCallback(() => {
    controllerRef.current?.abort();
    rangeRequest.current = null;
    metadataRequest.current = null;
    snapshotRequest.current = null;
    archiveRequest.current = null;
    chunkRequests.current.clear();
    cellRequests.current.clear();
  }, []);

  useEffect(() => cancelRequests, [cancelRequests]);

  const reset = useCallback(() => {
    cancelRequests();
    recentCells.current.clear();
    retryAfter.current.clear();
    setCells(new Map());
    setSnapshot(null);
    setRange(null);
    setMetadata(null);
    setArchiveProgress(undefined);
  }, [cancelRequests]);

  return {
    range, metadata, snapshot, cells, archiveProgress, loadRange, loadMetadata, preloadSnapshot,
    loadCell, hasCell, ensureExchangeData, reset,
  };
}
