"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

function normalizeName(name: string) {
  return name.normalize('NFKD').replace(/[\p{Diacritic}'’]/gu, '').toLowerCase().trim();
}

export default function TerritorySearch({ names, onSelect }: {
  names: readonly string[];
  onSelect: (name: string) => void;
}) {
  const listId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const searchable = useMemo(() => names.map(name => ({ name, key: normalizeName(name) }))
    .sort((a, b) => a.name.localeCompare(b.name)), [names]);
  const normalized = normalizeName(query);
  const matches = useMemo(() => {
    if (!normalized) return [];
    const exact = searchable.find(entry => entry.key === normalized);
    const prefix = searchable.filter(entry => entry !== exact && entry.key.startsWith(normalized));
    const partial = searchable.filter(entry => entry.key.includes(normalized) && !entry.key.startsWith(normalized));
    return [...(exact ? [exact] : []), ...prefix, ...partial].slice(0, 8);
  }, [normalized, searchable]);
  const index = Math.min(active, Math.max(0, matches.length - 1));
  const expanded = focused && !!normalized;

  useEffect(() => {
    if (!focused) return;
    const blurOutside = (event: PointerEvent) => {
      if (!search.current?.contains(event.target as Node)) searchInput.current?.blur();
    };
    document.addEventListener('pointerdown', blurOutside, true);
    return () => document.removeEventListener('pointerdown', blurOutside, true);
  }, [focused]);

  function select(name: string) {
    setQuery(name);
    setFocused(false);
    setActive(0);
    onSelect(name);
    searchInput.current?.blur();
  }

  return (
    <div ref={search} className="map-territory-search" data-map-ui
      onMouseDown={event => event.stopPropagation()}
      onTouchStart={event => event.stopPropagation()}
      onTouchMove={event => event.stopPropagation()}
      onTouchEnd={event => event.stopPropagation()}>
      <div className="map-territory-search-field">
        <Search size={16} aria-hidden="true" />
        <input
          ref={searchInput}
          role="combobox"
          aria-label="Find territory"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={expanded && matches.length ? `${listId}-${index}` : undefined}
          autoComplete="off"
          placeholder="Find territory"
          value={query}
          onFocus={event => {
            event.currentTarget.select();
            setFocused(true);
          }}
          onBlur={() => setFocused(false)}
          onChange={event => {
            setQuery(event.target.value);
            setActive(0);
            setFocused(true);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              searchInput.current?.blur();
              return;
            }
            if (!matches.length) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const direction = event.key === 'ArrowDown' ? 1 : -1;
              setActive(expanded ? (index + direction + matches.length) % matches.length : 0);
              setFocused(true);
            } else if (event.key === 'Enter' && expanded) {
              event.preventDefault();
              select(matches[index].name);
            }
          }}
        />
      </div>
      {expanded && (
        <div className="map-territory-search-results">
          <ul id={listId} role="listbox" aria-label="Territories">
            {matches.map(({ name }, i) => (
              <li key={name} id={`${listId}-${i}`} role="option" aria-selected={i === index}
                onMouseDown={event => event.preventDefault()}
                onMouseMove={() => setActive(i)}
                onClick={() => select(name)}>
                {name}
              </li>
            ))}
          </ul>
          {!matches.length && <div role="status">No matching territories</div>}
        </div>
      )}
    </div>
  );
}
