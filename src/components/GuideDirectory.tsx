import { useEffect, useMemo, useRef, useState } from "react";

// A long, one-row-per-entry index (writers, characters) with type filters,
// a sort menu and an A–Z rail for jumping through the alphabetical list.

export interface DirectoryRow {
  id: string;
  label: string;
  bengaliLabel?: string;
  sub?: string; // e.g. a character's creator
  filter: string; // which filter chip the row belongs to
  tag: string;
  count: number;
  latest: string; // ISO date of the most recent broadcast
}

export interface DirectoryFilter {
  value: string;
  label: string;
  title?: string;
}

type DirectorySort = "count" | "az" | "latest";

const SORTS: { value: DirectorySort; label: string }[] = [
  { value: "count", label: "Most stories" },
  { value: "az", label: "A–Z" },
  { value: "latest", label: "Latest aired" },
];
const ALPHABET = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];

// "Émile" files under E; anything that isn't a Latin letter files under #.
const letterOf = (label: string) => {
  const first = label.normalize("NFD").replace(/[̀-ͯ]/g, "").charAt(0).toUpperCase();
  return first >= "A" && first <= "Z" ? first : "#";
};
const countLabel = (count: number) => `${count} ${count === 1 ? "story" : "stories"}`;

interface GuideDirectoryProps {
  rows: DirectoryRow[];
  filters: DirectoryFilter[]; // the first is "all"
  activeId?: string;
  ready: boolean; // false while the catalogue is loading: counts are hidden
  label: string; // e.g. "Writer type"
  onSelect: (id: string) => void;
}

export function GuideDirectory({ rows, filters, activeId, ready, label, onSelect }: GuideDirectoryProps) {
  const [sort, setSort] = useState<DirectorySort>("count");
  const [filter, setFilter] = useState(filters[0]?.value ?? "all");
  const [pendingLetter, setPendingLetter] = useState<string | null>(null);
  const letterRefs = useRef(new Map<string, HTMLElement>());
  const allValue = filters[0]?.value;

  const filterCounts = useMemo(() => {
    const counts = new Map<string, number>([[allValue, rows.length]]);
    rows.forEach((row) => counts.set(row.filter, (counts.get(row.filter) ?? 0) + 1));
    return counts;
  }, [allValue, rows]);
  const visibleFilters = filters.filter(({ value }) => value === allValue || (filterCounts.get(value) ?? 0) > 0);
  const activeFilter = visibleFilters.some(({ value }) => value === filter) ? filter : allValue;

  const directory = useMemo(() => {
    const list = rows
      .filter((row) => activeFilter === allValue || row.filter === activeFilter)
      .map((row) => ({ ...row, letter: letterOf(row.label) }));
    const byName = (a: DirectoryRow, b: DirectoryRow) => a.label.localeCompare(b.label, "en", { sensitivity: "base" });
    if (sort === "az") list.sort((a, b) => (a.letter === "#" ? 1 : 0) - (b.letter === "#" ? 1 : 0) || byName(a, b));
    else if (sort === "latest") list.sort((a, b) => b.latest.localeCompare(a.latest) || byName(a, b));
    else list.sort((a, b) => b.count - a.count || byName(a, b));
    return list;
  }, [activeFilter, allValue, rows, sort]);
  const letters = useMemo(() => new Set(directory.map(({ letter }) => letter)), [directory]);

  // The rail always jumps through the alphabetical list.
  const jumpToLetter = (letter: string) => {
    if (sort !== "az") setSort("az");
    setPendingLetter(letter);
  };
  useEffect(() => {
    if (!pendingLetter) return;
    letterRefs.current.get(pendingLetter)?.scrollIntoView({ block: "start" });
    setPendingLetter(null);
  }, [pendingLetter, directory]);

  return (
    <div className="writer-directory">
      <div className="writer-directory-controls">
        <div role="group" aria-label={label}>
          {visibleFilters.map(({ value, label: chip, title }) => (
            <button key={value} type="button" title={title} className={activeFilter === value ? "active" : ""} aria-pressed={activeFilter === value} onClick={() => setFilter(value)}>
              {chip}<em>{filterCounts.get(value) ?? 0}</em>
            </button>
          ))}
        </div>
        <label>
          <span>Sort</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as DirectorySort)}>
            {SORTS.map(({ value, label: option }) => <option key={value} value={value}>{option}</option>)}
          </select>
        </label>
      </div>
      <div className="writer-directory-body">
        <ol className="writer-list">
          {directory.map((row, index) => {
            const firstOfLetter = sort === "az" && (index === 0 || directory[index - 1].letter !== row.letter);
            const active = row.id === activeId;
            const secondLine = [row.bengaliLabel, row.sub].filter(Boolean).join(" · ");
            return (
              <li key={row.id}>
                {firstOfLetter && <span className="writer-letter" ref={(node) => { if (node) letterRefs.current.set(row.letter, node); else letterRefs.current.delete(row.letter); }}>{row.letter}</span>}
                <button type="button" className={active ? "active" : ""} aria-current={active ? "true" : undefined} onClick={() => onSelect(row.id)}>
                  <span className="writer-name"><strong>{row.label}</strong>{secondLine && <small>{secondLine}</small>}</span>
                  <span className={`writer-type ${row.filter}`}>{row.tag}</span>
                  <em>{ready ? countLabel(row.count) : ""}</em>
                </button>
              </li>
            );
          })}
        </ol>
        <nav className="writer-rail" aria-label="Jump to letter">
          {ALPHABET.map((letter) => (
            <button key={letter} type="button" disabled={!letters.has(letter)} onClick={() => jumpToLetter(letter)} aria-label={`Entries starting with ${letter}`}>{letter}</button>
          ))}
        </nav>
      </div>
    </div>
  );
}
