import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import {
  AlignLeft, AlignCenter, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowRightToLine, Baseline, Bold,
  ChartNoAxesColumn,  ChevronDown, DecimalsArrowLeft, DecimalsArrowRight, DollarSign, EllipsisVertical, Funnel, Grid2X2, Italic, Link2, Minus, PaintBucket, PaintRoller, Percent,
  Plus, Printer, Redo2, RotateCcwSquare, Scissors, Sigma, Strikethrough, TableCellsMerge, Undo2, WrapText,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { activeStyle, applyStyle, isMerged } from '../../lib/sheets/formatting';
import { ACTIONS, borderLine, isChecked, isDisabled, labelOf, perform, setBorderLine, shortcutOf } from './actions';
import type { ActionId, App } from './actions';
import ColorChoices from './ColorChoices';
import type { MenuItem } from './ContextMenu';
import { alignItems, fontItems, functionItems, mergeItems, numberItems, rotateItems, sizeItems, valignItems, wrapItems, zoomItems } from './menus';

const LOOKS_ONLY = 'Changes how the number looks. The value stays the same.';

const TIPS: Partial<Record<ActionId, string>> = {
  formatCurrency: LOOKS_ONLY, formatPercent: LOOKS_ONLY, moreDecimals: LOOKS_ONLY, fewerDecimals: LOOKS_ONLY,
};
const NAMES: Partial<Record<ActionId, string>> = { formatCurrency: 'Format as currency', formatPercent: 'Format as percent', print: 'Print', link: 'Insert a link', chart: 'Insert a chart' };

function BorderSwatches({ app, close }: { app: App; close: () => void }) {
  const [line, setLine] = useState(borderLine);
  const change = (changes: Partial<typeof line>): void => {
    setBorderLine(changes);
    setLine(borderLine());
  };
  const kinds: [ActionId, string][] = [
    ['borderAll', 'M2 2h14v14H2zM9 2v14M2 9h14'], ['borderInner', 'M9 2v14M2 9h14'], ['borderHorizontal', 'M2 9h14'], ['borderVertical', 'M9 2v14'], ['borderOuter', 'M2 2h14v14H2z'],
    ['borderLeft', 'M2 2v14'], ['borderTop', 'M2 2h14'], ['borderRight', 'M16 2v14'], ['borderBottom', 'M2 16h14'], ['borderNone', ''],
  ];
  return (
    <div className="ns-borders">
      <div className="ns-choices">
        {kinds.map(([id, path]) => (
          <button key={id} type="button" aria-label={labelOf(id, app.session)} title={`${labelOf(id, app.session)}${shortcutOf(id) ? ` (${shortcutOf(id)})` : ''}`} onClick={() => { perform(app, id); close(); }}>
            <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
              <path d="M2 2h14v14H2zM9 2v14M2 9h14" className="ns-border-guide" />
              <path d={path} className="ns-border-line" />
            </svg>
          </button>
        ))}
      </div>
      <label>
        Line
        <select value={line.style} onChange={(event) => change({ style: event.target.value as typeof line.style })}>
          {(['thin', 'medium', 'thick', 'dashed', 'dotted', 'double'] as const).map((style) => <option key={style} value={style}>{style[0].toUpperCase() + style.slice(1)}</option>)}
        </select>
      </label>
      <label>
        Colour
        <input type="color" value={line.color} onChange={(event) => change({ color: event.target.value })} />
      </label>
    </div>
  );
}

export default function Toolbar({ app }: { app: App }) {
  const { session } = app;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [size, setSize] = useState<string | null>(null);
  const style = activeStyle(session);

  // The row holds what fits. The rest wraps out of sight until the button at the end shows it.
  useLayoutEffect(() => {
    const root = rootRef.current!;
    const measure = (): void => {
      const tools = [...root.children] as HTMLElement[];
      setHasMore(tools.length > 0 && tools[tools.length - 1].offsetTop > tools[0].offsetTop + 8);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    measure();
    return () => observer.disconnect();
  }, []);

  // One stop for the Tab key; the arrow keys move along.
  useEffect(() => {
    const buttons = [...rootRef.current!.querySelectorAll<HTMLElement>('button, input')];
    if (!buttons.some((button) => button.tabIndex === 0 && !(button as HTMLButtonElement).disabled)) {
      const first = buttons.find((button) => !(button as HTMLButtonElement).disabled);
      if (first) first.tabIndex = 0;
    }
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const target = event.target as HTMLElement;
    if (!step || (target instanceof HTMLInputElement && target.value !== '')) return;
    const root = rootRef.current!;
    const inView = (button: HTMLElement): boolean => isOpen || button.offsetTop < root.clientHeight;
    const buttons = [...root.querySelectorAll<HTMLElement>('button:not(:disabled), input')].filter(inView);
    const next = buttons[(buttons.indexOf(target) + step + buttons.length) % buttons.length];
    buttons.forEach((button) => { button.tabIndex = button === next ? 0 : -1; });
    next.focus();
    event.preventDefault();
  };

  const button = (id: ActionId, Icon: LucideIcon): ReactNode => {
    const name = NAMES[id] ?? labelOf(id, session);
    const shortcut = shortcutOf(id);
    const isToggle = (ACTIONS[id] as { checked?: unknown }).checked !== undefined;
    return (
      <button
        key={id}
        type="button"
        className="ns-tool"
        data-action={id}
        tabIndex={-1}
        aria-label={name}
        title={`${name}${shortcut ? ` (${shortcut})` : ''}${TIPS[id] ? `\n${TIPS[id]}` : ''}`}
        disabled={isDisabled(id, session)}
        aria-pressed={isToggle ? isChecked(id, session) : undefined}
        onClick={() => perform(app, id)}
      >
        <Icon aria-hidden="true" size={17} />
      </button>
    );
  };

  const menuButton = (name: string, content: ReactNode, items: () => MenuItem[], isForm = false, className = ''): ReactNode => (
    <button
      type="button"
      className={`ns-tool ns-tool-menu ${className}`}
      data-action={name}
      tabIndex={-1}
      aria-label={name}
      title={name}
      aria-haspopup={isForm ? 'dialog' : 'menu'}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        if (session.commitEdit()) app.openMenu({ label: name, x: box.left, y: box.bottom + 2, items: items(), isForm });
      }}
    >
      {content}
      <ChevronDown aria-hidden="true" size={12} />
    </button>
  );

  const colorButton = (name: string, Icon: LucideIcon, key: 'color' | 'fill', none: string): ReactNode =>
    menuButton(name, <span className="ns-tool-color"><Icon aria-hidden="true" size={17} /><i style={{ background: style[key] ?? 'transparent' }} /></span>, () => [{
      key,
      custom: (close) => (
        <ColorChoices
          label={name} value={style[key] ?? null} none={none}
          onChange={(color) => {
            session.emit({ type: 'menu', id: key });
            applyStyle(session, { [key]: color }, name.toLowerCase());
            close();
          }}
        />
      ),
    }]);

  const setFontSize = (): void => {
    const value = Math.round(Number(size));
    setSize(null);
    if (value >= 6 && value <= 100 && session.commitEdit()) applyStyle(session, { size: value === 10 ? null : value }, 'font size');
  };

  const Align = { left: AlignLeft, center: AlignCenter, right: AlignRight }[style.align ?? 'left'];
  const Valign = { top: AlignVerticalJustifyStart, middle: AlignVerticalJustifyCenter, bottom: AlignVerticalJustifyEnd }[style.valign ?? 'bottom'];
  const Wrap = { overflow: ArrowRightToLine, wrap: WrapText, clip: Scissors }[style.wrap ?? 'overflow'];
  const shownSize = String(style.size ?? 10);

  return (
    <div className={`ns-toolbar${isOpen ? ' ns-toolbar-open' : ''}`}>
      <div
        ref={rootRef}
        role="toolbar"
        aria-label="Formatting"
        onKeyDown={onKeyDown}
        // Pressing a button leaves the typing where it was.
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
      >
        {button('undo', Undo2)}
        {button('redo', Redo2)}
        {button('print', Printer)}
        {button('paintFormat', PaintRoller)}
        <hr />
        {menuButton('Zoom', `${Math.round(session.view.zoom * 100)}%`, () => zoomItems(app))}
        <hr />
        {button('formatCurrency', DollarSign)}
        {button('formatPercent', Percent)}
        {button('fewerDecimals', DecimalsArrowLeft)}
        {button('moreDecimals', DecimalsArrowRight)}
        {menuButton('More number formats', '123', () => numberItems(app))}
        <hr />
        {menuButton('Font', <span className="ns-tool-font">{style.font ?? 'Arial'}</span>, () => fontItems(app))}
        <hr />
        {button('sizeDown', Minus)}
        <input
          className="ns-tool-size"
          aria-label="Font size"
          title="Font size"
          inputMode="numeric"
          tabIndex={-1}
          value={size ?? shownSize}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setSize(event.target.value)}
          onBlur={() => { if (size !== null) setFontSize(); }}
          onDoubleClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            app.openMenu({ label: 'Font size', x: box.left, y: box.bottom + 2, items: sizeItems(app) });
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'Escape') setSize(null);
            else if (size !== null) setFontSize();
            app.focusCell();
          }}
        />
        {button('sizeUp', Plus)}
        <hr />
        {button('bold', Bold)}
        {button('italic', Italic)}
        {button('strike', Strikethrough)}
        {colorButton('Text colour', Baseline, 'color', 'Automatic')}
        <hr />
        {colorButton('Fill colour', PaintBucket, 'fill', 'No fill')}
        {menuButton('Borders', <Grid2X2 aria-hidden="true" size={17} />, () => [{ key: 'borders', custom: (close) => <BorderSwatches app={app} close={close} /> }], true)}
        {menuButton('Merge cells', <TableCellsMerge aria-hidden="true" size={17} className={isMerged(session) ? 'ns-tool-on' : ''} />, () => mergeItems(app))}
        <hr />
        {menuButton('Horizontal alignment', <Align aria-hidden="true" size={17} />, () => alignItems(app))}
        {menuButton('Vertical alignment', <Valign aria-hidden="true" size={17} />, () => valignItems(app))}
        {menuButton('Text wrapping', <Wrap aria-hidden="true" size={17} />, () => wrapItems(app))}
        {menuButton('Text rotation', <RotateCcwSquare aria-hidden="true" size={17} />, () => rotateItems(app))}
        <hr />
        {button('link', Link2)}
        {button('chart', ChartNoAxesColumn)}
        <button
          type="button" className="ns-tool" tabIndex={-1} aria-label={labelOf('filter', session)} title={labelOf('filter', session)}
          aria-pressed={session.sheet.filter !== null} onClick={() => perform(app, 'filter')}
        >
          <Funnel aria-hidden="true" size={17} />
        </button>
        {menuButton('Functions', <Sigma aria-hidden="true" size={17} />, () => functionItems(app))}
      </div>
      {hasMore || isOpen ? (
        <button type="button" className="ns-tool" aria-label={isOpen ? 'Fewer tools' : 'More tools'} title={isOpen ? 'Fewer tools' : 'More tools'} aria-expanded={isOpen} onMouseDown={(event) => event.preventDefault()} onClick={() => setIsOpen(!isOpen)}>
          <EllipsisVertical aria-hidden="true" size={17} />
        </button>
      ) : null}
    </div>
  );
}
