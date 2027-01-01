import type { Item, Part } from '../view';
import { onArrowKey, onKeyboardFocus } from './ui/events';
import { Faces } from './ui/Faces';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { ItemIcon } from './ui/ItemIcon';

type ChartView = Part<'chart'>;
/** Distance between the dots behind the chart. */
const DOT_SPACING = 24;
/** Where belts cross, the one on top gets a gap around it. */
const BELT_GAP = 6;

export function Flowchart({ chart, isNarrow }: { chart: ChartView; isNarrow: boolean }) {
  const { view } = chart;
  const spacing = `${(DOT_SPACING * view.k).toFixed(2)}px`;
  const [x, y] = [view.x.toFixed(1), view.y.toFixed(1)];
  return (
    <div class="stage" style={{ height: isNarrow ? `${chart.height}px` : '100%' }}>
      <div
        class="chart"
        ref={chart.ref}
        onMouseLeave={chart.clearHover}
        style={{
          cursor: chart.isMoving ? 'grabbing' : 'grab',
          backgroundSize: `${spacing} ${spacing}`,
          backgroundPosition: `${x}px ${y}px`,
        }}
      >
        <div
          class={`chart-content ${chart.glides ? 'glides' : ''}`}
          style={{
            width: `${chart.width}px`,
            height: `${chart.contentHeight}px`,
            transform: `translate(${x}px,${y}px) scale(${view.k.toFixed(4)})`,
          }}
        >
          <Belts chart={chart} />
          {chart.cards.map((card) => (
            <Card key={card.id} card={card} clearHover={chart.clearHover} />
          ))}
          {chart.labels.map((label, i) => (
            <span
              key={i}
              class={`belt-label ${chart.isDimmed ? 'is-strong' : ''}`}
              style={{ left: `${label.x}px`, top: `${label.y}px` }}
            >
              {label.amount && <span class="block">{label.amount}</span>}
              {label.lanes && <span class="block">{label.lanes}</span>}
            </span>
          ))}
        </div>
      </div>
      <div class="stage-controls float">
        <IconButton icon="minus" label="Zoom out" onClick={chart.zoomOut} />
        <span class="soft zoom-text">{chart.zoomText}</span>
        <IconButton icon="plus" label="Zoom in" onClick={chart.zoomIn} />
        <button type="button" class="ghost" onClick={chart.fit}>
          Fit
        </button>
        {chart.tidy && (
          <button type="button" class="ghost" onClick={chart.tidy} title="Put every card back in its tidy place">
            Tidy up
          </button>
        )}
      </div>
    </div>
  );
}

function Belts({ chart }: { chart: ChartView }) {
  return (
    <svg class="belts" width={chart.width} height={chart.contentHeight} fill="none" aria-hidden="true">
      <g class={`belts-all ${chart.isDimmed ? 'is-dimmed' : ''}`}>
        {chart.nets.map((net) => (
          <g key={net.id}>
            {net.belts.map((belt, i) => (
              <path key={i} d={belt.path} stroke="var(--bg)" stroke-width={belt.stroke + BELT_GAP} />
            ))}
            {net.belts.map((belt, i) => (
              <path key={i} d={belt.path} stroke={net.color} stroke-width={belt.stroke} />
            ))}
          </g>
        ))}
        {chart.byproducts.map((belt, i) => (
          <path key={i} d={belt.path} stroke={belt.color} stroke-width={belt.stroke} stroke-dasharray="7 6" />
        ))}
      </g>
      {chart.highlighted.map((belt) => (
        <g key={belt.path} stroke-linecap="round">
          <path d={belt.path} stroke={belt.color} stroke-width={belt.stroke} />
          <path class="belt-flow" d={belt.path} stroke="#fff" stroke-opacity=".75" stroke-width="2" />
        </g>
      ))}
    </svg>
  );
}

function Card({ card, clearHover }: { card: Item<ChartView['cards']>; clearHover: () => void }) {
  const classes = [
    'card',
    `is-${card.state}`,
    card.isLeftover && 'is-leftover',
    card.isFaded && 'is-faded',
    card.isCramped && 'is-cramped',
  ];
  return (
    <button
      type="button"
      class={classes.filter(Boolean).join(' ')}
      data-card={card.id}
      style={{ left: `${card.x}px`, top: `${card.y}px` }}
      onClick={card.select}
      onKeyDown={onArrowKey(card.nudge)}
      onMouseEnter={card.enter}
      onMouseLeave={clearHover}
      onFocus={onKeyboardFocus(card.reveal)}
      onBlur={clearHover}
      aria-label={card.label}
      aria-pressed={card.isOpen}
    >
      <span class="card-top">
        <ItemIcon at={card.icon} size={54} />
        <span class="card-rate">
          <span class="strong">{card.rate}</span>
          {/* A long amount has its unit below. */}
          <wbr />
          <span class="soft">{card.unit}</span>
          {card.was && <span class="soft card-was">was {card.was}</span>}
        </span>
      </span>
      <span class="block">
        <span class="card-name">{card.name}</span>
        <span class={`card-note clip ${card.isWarning ? 'alert-text' : 'soft'}`}>{card.note}</span>
      </span>
      <Faces faces={card.readers} />
      {card.isBuilt && (
        <span class="card-built">
          <Icon name="tick" />
        </span>
      )}
    </button>
  );
}
