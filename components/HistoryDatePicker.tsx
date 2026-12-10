"use client";

import { useState } from "react";
import PickerField from "./PickerField";

interface HistoryDatePickerProps {
  current: Date;
  earliest: Date;
  latest: Date;
  onJump: (date: Date) => void;
  vertical?: boolean;
}

const twoDigits = (value: number) => String(value).padStart(2, '0');
const dateField = (date: Date) =>
  `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
const timeField = (date: Date) => `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;

export default function HistoryDatePicker({ current, earliest, latest, onJump, vertical }: HistoryDatePickerProps) {
  const [draft, setDraft] = useState<{ cursor: number; date: string; time: string } | null>(null);
  const cursor = current.getTime();
  const date = draft?.cursor === cursor ? draft.date : dateField(current);
  const time = draft?.cursor === cursor ? draft.time : timeField(current);
  if (draft && draft.cursor !== cursor) setDraft(null);

  function seek(nextDate: string, nextTime: string) {
    const timestamp = Date.parse(`${nextDate}T${nextTime}`);
    if (!Number.isFinite(timestamp)) {
      setDraft({ cursor, date: nextDate, time: nextTime });
      return;
    }

    const clamped = Math.max(earliest.getTime(), Math.min(latest.getTime(), timestamp));
    setDraft(null);
    if (clamped !== cursor) onJump(new Date(clamped));
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: vertical ? 'column' : 'row',
      alignItems: vertical ? 'stretch' : 'center',
      gap: '0.375rem',
      flexWrap: vertical ? 'nowrap' : 'wrap',
      justifyContent: 'center',
      width: vertical ? '100%' : undefined,
      maxWidth: vertical ? '10rem' : undefined,
    }}>
      <PickerField
        type="date"
        label="History date"
        value={date}
        onChange={value => seek(value, time)}
        min={dateField(earliest)}
        max={dateField(latest)}
        width={vertical ? '100%' : '8.5rem'}
      />
      <PickerField
        type="time"
        label="History time"
        value={time}
        onChange={value => seek(date, value)}
        width={vertical ? '100%' : '7rem'}
      />
    </div>
  );
}
