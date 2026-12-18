import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { kgGetChildren, kgGetSemantics } from '../api/tinkarApi';
import type { SearchResult } from '../api/types';
import { SemanticsView } from './SemanticsView';
import { PatternsPanel } from './PatternsPanel';
import { Spinner } from './Spinner';
import { NAVIGATOR_PREMISE, NAVIGATOR_ROOT, nameOf, type NavigatorConcept, type NavigatorReveal } from './navigator';

/** A concept's place in the tree. The same concept can sit under several parents, so a place is
 * its whole line from the root, not the concept alone. */
type Place = NavigatorConcept & { key: string };

/** The parent pinned to the top of the tree, as Komet desktop pins it while you scroll its children. */
type Pinned = Place & { depth: number };

const keyUnder = (parentKey: string | null, id: string) => (parentKey ? `${parentKey}/${id}` : id);
const parentKeyOf = (key: string) => (key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : null);

/** Each level of the tree steps in this far. */
const INDENT_REM = 1;

/** The left column's width: dragged wider or narrower, and remembered in this browser. */
const WIDTH = { key: 'komet-web.navigator.width', initial: 300, min: 220, max: 720, step: 16 };

function savedWidth(): number {
  try {
    const saved = Number(localStorage.getItem(WIDTH.key));
    return saved >= WIDTH.min && saved <= WIDTH.max ? saved : WIDTH.initial;
  } catch {
    return WIDTH.initial;
  }
}

function saveWidth(width: number) {
  try {
    localStorage.setItem(WIDTH.key, String(width));
  } catch {
    // Not remembered, as in a private window; the width still holds for this visit.
  }
}

const clampWidth = (width: number) =>
  Math.round(Math.min(Math.max(width, WIDTH.min), Math.min(WIDTH.max, window.innerWidth * 0.6)));

/** The row for a place, if it is in the tree. */
function rowFor(tree: HTMLElement, key: string): HTMLElement | null {
  return tree.querySelector<HTMLElement>(`.navigator-row[data-key="${CSS.escape(key)}"]`);
}

/** How much of the tree's top the pinned parent covers. */
function pinnedHeight(tree: HTMLElement): number {
  return tree.parentElement?.querySelector<HTMLElement>('.navigator-pinned')?.offsetHeight ?? 0;
}

/**
 * Scrolls the tree, and only the tree, so a revealed row sits in the middle of what can be seen
 * of it. scrollIntoView would scroll the page as well.
 */
function scrollTreeTo(row: HTMLElement) {
  const tree = row.closest<HTMLElement>('.navigator-tree');
  if (!tree) return;
  const t = tree.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  const top = t.top + pinnedHeight(tree);
  const seen = Math.max(0, Math.min(t.bottom, window.innerHeight) - top);
  tree.scrollTop += r.top - top - seen / 2 + r.height / 2;
}

/**
 * The parent of the first row in view, when that parent's own row has scrolled out of sight:
 * what Komet desktop pins to the top of its navigator.
 */
function pinnedFor(tree: HTMLElement): Pinned | null {
  const rows = tree.querySelectorAll<HTMLElement>('.navigator-row');
  const treeTop = tree.getBoundingClientRect().top;
  const top = treeTop + pinnedHeight(tree);
  // Rows are in the order they are drawn, top to bottom: find the first still showing.
  let low = 0;
  let high = rows.length - 1;
  let first = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (rows[mid].getBoundingClientRect().bottom > top) {
      first = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  if (first < 0) return null;
  const parentKey = parentKeyOf(rows[first].dataset.key ?? '');
  const parentRow = parentKey ? rowFor(tree, parentKey) : null;
  // Pinned only once the parent's own row has left the tree's top edge; the pinned bar's height
  // is not counted here, or a parent the bar alone covered would stay pinned at the very top.
  if (!parentKey || !parentRow || parentRow.getBoundingClientRect().top >= treeTop) return null;
  return {
    key: parentKey,
    id: parentRow.dataset.id ?? '',
    name: parentRow.dataset.name ?? '',
    depth: Number(parentRow.dataset.depth ?? 0),
  };
}

/** The branches to open, and the place to pick, for a reveal. */
function placesFor(reveal: NavigatorReveal): { open: string[]; picked: Place } {
  const keys: string[] = [];
  let key: string | null = null;
  for (const concept of reveal.line) {
    key = keyUnder(key, concept.id);
    keys.push(key);
  }
  const last = reveal.line[reveal.line.length - 1];
  return { open: keys.slice(0, -1), picked: { ...last, key: keys[keys.length - 1] } };
}

/**
 * One concept in the tree. Its children are asked for only when it is opened, and kept by
 * React Query, so closing and reopening it does not ask again.
 */
function TreeNode({
  concept,
  parentKey,
  depth,
  hasChildren,
  ancestors,
  openKeys,
  onToggle,
  picked,
  onPick,
  scrollTo,
}: {
  concept: NavigatorConcept;
  parentKey: string | null;
  depth: number;
  /** As the service says, when it says: an older service leaves it out. */
  hasChildren: boolean | undefined;
  /** The concepts above this one on its line, so a cycle in the data cannot open forever. */
  ancestors: ReadonlySet<string>;
  openKeys: ReadonlySet<string>;
  onToggle: (key: string) => void;
  picked: Place | null;
  onPick: (place: Place) => void;
  /** The place a reveal asked to bring into view, and which reveal asked. */
  scrollTo: { key: string; nonce: number } | null;
}) {
  const key = keyUnder(parentKey, concept.id);
  const open = openKeys.has(key);
  const cycle = ancestors.has(concept.id);

  const children = useQuery({
    queryKey: ['navigator-children', concept.id],
    queryFn: () => kgGetChildren(concept.id, { premiseType: NAVIGATOR_PREMISE }),
    enabled: open && !cycle && hasChildren !== false,
    staleTime: 60_000,
  });

  const sorted = [...(children.data?.results ?? [])].sort((a: SearchResult, b: SearchResult) =>
    nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' }),
  );
  // A leaf is known beforehand when the service says so, as Komet desktop knows it; otherwise
  // only once opened and found empty.
  const leaf = cycle || hasChildren === false
    || (children.isSuccess && children.data.success && sorted.length === 0);
  const isPicked = picked?.key === key;
  const below = new Set(ancestors).add(concept.id);

  // Brings the revealed concept into view once per reveal, when its row first appears.
  const scrollRef = scrollTo?.key === key
    ? (row: HTMLDivElement | null) => {
        if (row && row.dataset.revealed !== String(scrollTo.nonce)) {
          row.dataset.revealed = String(scrollTo.nonce);
          scrollTreeTo(row);
        }
      }
    : undefined;

  return (
    <li role="treeitem" aria-expanded={leaf ? undefined : open} aria-selected={isPicked}>
      <div
        className="navigator-row"
        style={{ paddingLeft: `${depth * INDENT_REM}rem` }}
        ref={scrollRef}
        data-key={key}
        data-id={concept.id}
        data-name={concept.name}
        data-depth={depth}
      >
        <button
          type="button"
          className={`navigator-toggle${leaf ? ' leaf' : ''}`}
          aria-label={leaf ? `${concept.name} has no children` : open ? `Close ${concept.name}` : `Open ${concept.name}`}
          disabled={leaf}
          onClick={() => onToggle(key)}
        >
          {leaf ? '−' : open ? '▼' : '▶'}
        </button>
        <button
          type="button"
          className={`navigator-concept${isPicked ? ' active' : ''}`}
          onClick={() => onPick({ ...concept, key })}
          onDoubleClick={() => !leaf && onToggle(key)}
          title={concept.name}
        >
          {concept.name}
        </button>
      </div>
      {open && !leaf && (
        <>
          {children.isLoading && (
            <div className="navigator-note" style={{ paddingLeft: `${(depth + 1) * INDENT_REM + 1.4}rem` }}>
              <Spinner label="Loading…" className="small" />
            </div>
          )}
          {(children.isError || (children.data && !children.data.success)) && (
            <div className="navigator-note error" style={{ paddingLeft: `${(depth + 1) * INDENT_REM + 1.4}rem` }}>
              {children.error instanceof Error
                ? children.error.message
                : children.data?.errorMessage || 'Could not load the children'}
            </div>
          )}
          {sorted.length > 0 && (
            <ul role="group">
              {sorted.map((child) => (
                <TreeNode
                  key={child.publicId[0]}
                  concept={{ id: child.publicId[0], name: nameOf(child) }}
                  parentKey={key}
                  depth={depth + 1}
                  hasChildren={child.hasChildren}
                  ancestors={below}
                  openKeys={openKeys}
                  onToggle={onToggle}
                  picked={picked}
                  onPick={onPick}
                  scrollTo={scrollTo}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

type NavigatorView = 'concepts' | 'patterns';

/**
 * Komet desktop's navigator: the concept hierarchy from the root, the concept picked showing its
 * details alongside, and a switch to the patterns. Each side stays mounted once shown, so
 * switching back keeps what was open and picked.
 */
export function NavigatorPanel({
  onViewMemberSemantics,
  reveal,
}: {
  /** Opens a pattern member's semantics, as the Patterns list offers. */
  onViewMemberSemantics: (conceptId: string, conceptName?: string) => void;
  /** The latest Show in Navigator, if any. */
  reveal: NavigatorReveal | null;
}) {
  const [view, setView] = useState<NavigatorView>('concepts');
  const [patternsOpened, setPatternsOpened] = useState(false);
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(() =>
    new Set([NAVIGATOR_ROOT.id, ...(reveal ? placesFor(reveal).open : [])]));
  const [picked, setPicked] = useState<Place | null>(() => (reveal ? placesFor(reveal).picked : null));
  const [revealSeen, setRevealSeen] = useState<number | null>(reveal?.nonce ?? null);
  const [pinned, setPinned] = useState<Pinned | null>(null);
  const [width, setWidth] = useState(savedWidth);
  const tree = useRef<HTMLDivElement>(null);
  // The drag's start, and the width it last set: saved on release, as the state may lag a render.
  const drag = useRef<{ x: number; width: number; latest: number } | null>(null);

  // A new reveal opens its line and picks its concept, adjusting state while rendering as React
  // advises for state that follows a prop, rather than in an effect.
  if (reveal && reveal.nonce !== revealSeen) {
    const places = placesFor(reveal);
    setRevealSeen(reveal.nonce);
    setView('concepts');
    setOpenKeys((before) => new Set([...before, ...places.open]));
    setPicked(places.picked);
  }

  const toggle = (key: string) =>
    setOpenKeys((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const show = (next: NavigatorView) => {
    if (next === 'patterns') setPatternsOpened(true);
    setView(next);
  };

  const repin = () => {
    if (!tree.current) return;
    const next = pinnedFor(tree.current);
    setPinned((before) => (before?.key === next?.key ? before : next));
  };

  /** Closes the pinned parent, first scrolling its own row to the top so the tree does not jump. */
  const closePinned = (place: Pinned) => {
    const row = tree.current ? rowFor(tree.current, place.key) : null;
    if (tree.current && row) {
      tree.current.scrollTop += row.getBoundingClientRect().top - tree.current.getBoundingClientRect().top;
    }
    toggle(place.key);
    setPinned(null);
  };

  const resizeStart = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, width, latest: width };
  };
  const resizeMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current.latest = clampWidth(drag.current.width + e.clientX - drag.current.x);
    setWidth(drag.current.latest);
  };
  const resizeEnd = () => {
    if (drag.current) saveWidth(drag.current.latest);
    drag.current = null;
  };
  const resizeKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -WIDTH.step : e.key === 'ArrowRight' ? WIDTH.step : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = clampWidth(width + step);
    setWidth(next);
    saveWidth(next);
  };

  const details = useQuery({
    queryKey: ['semantics', picked?.id],
    queryFn: () => kgGetSemantics(picked!.id),
    enabled: !!picked,
  });

  const scrollTo = reveal ? { key: placesFor(reveal).picked.key, nonce: reveal.nonce } : null;

  return (
    <div className="navigator-panel" style={{ '--navigator-width': `${width}px` } as CSSProperties}>
      <div className="navigator-switch-row">
        <div className="navigator-switch" role="tablist" aria-label="Navigator">
          {(['concepts', 'patterns'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              className={`navigator-switch-option${view === v ? ' active' : ''}`}
              onClick={() => show(v)}
            >
              {v === 'concepts' ? 'Concepts' : 'Patterns'}
            </button>
          ))}
        </div>
      </div>

      <div className="navigator-layout" hidden={view !== 'concepts'}>
        <section className="navigator-tree-frame" aria-label="Concept hierarchy">
          {pinned && (
            <div className="navigator-pinned navigator-row" style={{ paddingLeft: `calc(0.5rem + ${pinned.depth * INDENT_REM}rem)` }}>
              <button
                type="button"
                className="navigator-toggle"
                aria-label={`Close ${pinned.name}`}
                onClick={() => closePinned(pinned)}
              >
                ▼
              </button>
              <button
                type="button"
                className={`navigator-concept${picked?.key === pinned.key ? ' active' : ''}`}
                onClick={() => setPicked(pinned)}
                title={pinned.name}
              >
                {pinned.name}
              </button>
            </div>
          )}
          <div className="navigator-tree" ref={tree} onScroll={repin}>
            <ul role="tree" aria-label="Concepts">
              <TreeNode
                concept={NAVIGATOR_ROOT}
                parentKey={null}
                depth={0}
                hasChildren={undefined}
                ancestors={new Set()}
                openKeys={openKeys}
                onToggle={toggle}
                picked={picked}
                onPick={setPicked}
                scrollTo={scrollTo}
              />
            </ul>
          </div>
          <div
            className="navigator-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label="Concept hierarchy width"
            aria-valuemin={WIDTH.min}
            aria-valuemax={WIDTH.max}
            aria-valuenow={width}
            tabIndex={0}
            title="Drag to widen or narrow the hierarchy"
            onPointerDown={resizeStart}
            onPointerMove={resizeMove}
            onPointerUp={resizeEnd}
            onPointerCancel={resizeEnd}
            onKeyDown={resizeKey}
          />
        </section>

        <section className="navigator-detail" aria-label="Concept details">
          {!picked && <p className="instructions">Pick a concept to see its details.</p>}
          {picked && details.isLoading && <Spinner label={`Loading ${picked.name}…`} />}
          {picked && (details.isError || (details.data && !details.data.success)) && (
            <div className="error-message">
              Error:{' '}
              {details.error instanceof Error
                ? details.error.message
                : details.data?.errorMessage || 'Could not load the concept'}
            </div>
          )}
          {picked && details.data?.success && (
            <SemanticsView
              data={details.data}
              conceptName={picked.name}
              conceptId={picked.id}
            />
          )}
        </section>
      </div>

      {patternsOpened && (
        <div hidden={view !== 'patterns'}>
          <PatternsPanel onViewSemantics={onViewMemberSemantics} />
        </div>
      )}
    </div>
  );
}
