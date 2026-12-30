import type { Item, Part } from '../../view';
import { onArrowKey } from '../ui/events';
import { Pointers } from './Pointers';
import { Faces } from '../ui/Faces';
import { RailwayLines, RailwayMarks } from './Railway';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';

export type MapView = Part<'map'>;

export function FactoryMap({ map, isNarrow }: { map: MapView; isNarrow: boolean }) {
  const { view, tip, scale } = map;
  const mine = map.pins.filter((p) => p.isMine);
  const others = map.pins.filter((p) => !p.isMine);
  const chosenSpot = map.spots.find((s) => s.isOn);
  return (
    <div class="stage" style={{ height: `${map.height}px` }}>
      <div class="map" ref={map.ref} style={{ cursor: map.cursor }}>
        <canvas ref={map.canvasRef} aria-hidden="true" />
        <div class="map-layer" style={{ transform: `translate(${view.x.toFixed(1)}px, ${view.y.toFixed(1)}px)` }}>
          {map.railway && <RailwayLines railway={map.railway} />}
          <Lines map={map} />
          {map.roads.map(
            ({ label, opacity }, i) =>
              label && (
                <span key={i} class="float road" style={{ left: `${label.x}px`, top: `${label.y}px`, opacity }}>
                  <ItemIcon at={label.icon} size={22} />
                  {label.text}
                </span>
              ),
          )}
          {map.railway && <RailwayMarks railway={map.railway} />}
          {map.spots.map((spot) => (
            <button
              key={spot.number}
              type="button"
              class={`spot ${spot.isOn ? 'on' : ''}`}
              onClick={spot.look}
              aria-label={spot.label}
              style={{ left: `${spot.x}px`, top: `${spot.y}px` }}
            >
              {spot.number}
            </button>
          ))}
          {/* In this order the keyboard goes from the factory to its nodes, and then to the other factories. */}
          {mine.map((pin) => (
            <Pin key={pin.id} pin={pin} />
          ))}
          {map.nodes.map((node) => (
            <ResourceNode key={node.index} node={node} map={map} />
          ))}
          {others.map((pin) => (
            <Pin key={pin.id} pin={pin} />
          ))}
          {map.pointers && <Pointers pointers={map.pointers} />}
        </div>
        {tip && (
          <div class={`float tip ${tip.isBelow ? 'under' : ''}`} style={{ left: `${tip.x}px`, top: `${tip.y}px` }}>
            <b>{tip.title}</b>
            <span>{tip.rate}</span>
            <span class="soft">{tip.note}</span>
          </div>
        )}
      </div>
      {isNarrow && chosenSpot && (
        <button type="button" class="here" onClick={chosenSpot.build}>
          Build here
        </button>
      )}
      <div class="stage-controls float">
        <button type="button" class="ghost tool" onClick={map.zoomOut} aria-label="Zoom out">
          <Icon name="minus" />
        </button>
        <span class="soft scale">
          <i style={{ width: `${scale.width}px` }} />
          {scale.text}
        </span>
        <button type="button" class="ghost tool" onClick={map.zoomIn} aria-label="Zoom in">
          <Icon name="plus" />
        </button>
        <button type="button" class="ghost tool" onClick={map.showWorld}>
          Whole map
        </button>
        <button type="button" class="ghost tool" onClick={map.showHome ?? undefined} disabled={!map.showHome}>
          {map.homeName}
        </button>
      </div>
    </div>
  );
}

function Lines({ map }: { map: MapView }) {
  return (
    <svg class="map-lines" width="1" height="1" fill="none" stroke-linecap="round" aria-hidden="true">
      {map.roads.map((road, i) => (
        <g key={i} style={{ opacity: road.opacity }}>
          <path d={road.path} stroke="var(--panel)" stroke-width="7" />
          <path d={road.path} stroke="var(--ink)" stroke-width="2.5" stroke-dasharray="2 8" />
        </g>
      ))}
      {map.lines.map((line, i) => (
        <path key={i} d={line.path} stroke={line.color} stroke-width={line.stroke} style={{ opacity: line.opacity }} />
      ))}
    </svg>
  );
}

function Pin({ pin }: { pin: Item<MapView['pins']> }) {
  const classes = [
    'pin',
    pin.side,
    pin.isBare && 'bare',
    pin.isMine && 'mine',
    pin.isFaint && 'faint',
    pin.isPlan && 'is-plan',
  ];
  return (
    <button
      type="button"
      class={classes.filter(Boolean).join(' ')}
      data-pin={pin.isMine ? 'mine' : 'other'}
      data-pace={pin.pace ?? undefined}
      onClick={pin.open}
      onKeyDown={pin.isMine ? onArrowKey(pin.nudge) : undefined}
      onFocus={pin.reveal}
      aria-label={pin.label}
      style={{ left: `${pin.x}px`, top: `${pin.y}px` }}
    >
      {pin.icons.map((icon) => (
        <ItemIcon key={icon} at={icon} size={30} />
      ))}
      <span class="clip">{pin.name}</span>
      <Faces faces={pin.visitors} />
    </button>
  );
}

function ResourceNode({ node, map }: { node: Item<MapView['nodes']>; map: MapView }) {
  return (
    <button
      type="button"
      class={`node ${node.hasPicture ? '' : 'far'}`}
      // A drag that starts on a node under the factory's name moves the factory.
      data-over={node.isCovered ? 'mine' : ''}
      data-use={node.use}
      onClick={() => map.selectNode(node.index)}
      onMouseEnter={() => map.showTip(node.index)}
      onMouseLeave={map.hideTip}
      onFocus={(e) => {
        map.reveal(e, node);
        map.showTip(node.index);
      }}
      onBlur={map.hideTip}
      tabIndex={node.isTabStop ? 0 : -1}
      aria-pressed={node.isOn}
      aria-label={node.label}
      style={{
        left: `${node.x.toFixed(1)}px`,
        top: `${node.y.toFixed(1)}px`,
        opacity: node.opacity,
        zIndex: node.isCovered ? 7 : node.layer,
        '--c': node.color,
      }}
    >
      {node.hasPicture ? (
        <>
          <span class="disc">
            <ItemIcon at={node.icon} size={26} />
          </span>
          <span class="pips">
            {Array.from({ length: node.purity + 1 }, (_, i) => (
              <i key={i} />
            ))}
          </span>
        </>
      ) : (
        <span class="speck" style={{ width: `${node.dotSize}px`, height: `${node.dotSize}px` }} />
      )}
    </button>
  );
}
