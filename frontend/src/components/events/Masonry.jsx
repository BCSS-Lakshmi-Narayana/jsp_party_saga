import React, { useEffect, useMemo, useRef, useState } from 'react';

/** Rough height of a card in pixels, only to keep the columns level. */
const heightOf = (item) => {
  const chars = Math.min(String(item.text || '').length, 260);
  const lines = Math.ceil(chars / 42) + 1;
  const media = (item.media || []).length ? 280 : 0;
  const quoted = item.quoted_content?.text ? 130 : 0;
  return 150 + lines * 23 + media + quoted;
};

/**
 * Cards of different heights packed without gaps. Each card goes to the shortest
 * column, so the newest ones stay at the top and adding more never moves the rest.
 */
export const Masonry = ({ items, render, minColumn = 380 }) => {
  const box = useRef(null);
  const [columns, setColumns] = useState(1);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = () => setColumns(Math.max(1, Math.min(4, Math.floor(el.clientWidth / minColumn))));
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [minColumn]);

  const packed = useMemo(() => {
    const cols = Array.from({ length: columns }, () => ({ height: 0, items: [] }));
    items.forEach((item, index) => {
      const shortest = cols.reduce((a, c) => (c.height < a.height ? c : a));
      shortest.items.push({ item, index });
      shortest.height += heightOf(item);
    });
    return cols;
  }, [items, columns]);

  return (
    <div ref={box} className="flex items-start gap-3">
      {packed.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col gap-3">
          {col.items.map(({ item, index }) => <React.Fragment key={item.id || index}>{render(item, index)}</React.Fragment>)}
        </div>
      ))}
    </div>
  );
};
