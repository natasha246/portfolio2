const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function createBoard(panel, source, palette) {
  const painting = document.querySelector(`[data-painting="${panel.id}"]`);
  const artwork = painting.querySelector('.artwork');
  const canvas = artwork.querySelector('canvas');
  const context = canvas.getContext('2d');
  const image = new Image();

  const tileSize = 12;
  const columns = canvas.width / tileSize;
  const rows = canvas.height / tileSize;
  const flapDuration = 175;
  const maxHoverDuration = 1500;
  const minHoverDuration = 650;
  const tiles = [];
  const activeTiles = new Map();
  const lastBurst = new Set();
  let frame;
  let revealing = false;
  let ready = false;
  let visible = false;
  let sectionTransition = false;
  let distanceSinceBurst = 0;
  let pointer;
  let restTimer;

  function drawTile(tile, top, bottom, flap = 0) {
    const { x, y } = tile;
    const half = tileSize / 2;
    context.fillStyle = top;
    context.fillRect(x, y, tileSize, half);
    context.fillStyle = bottom;
    context.fillRect(x, y + half, tileSize, half);

    // Tint the gutters with the surrounding flap colors.
    context.fillStyle = '#111e2a38';
    context.fillRect(x + tileSize - 1, y, 1, tileSize);
    context.fillRect(x, y + tileSize - 1, tileSize - 1, 1);
    context.fillRect(x, y + half - 1, tileSize - 1, 1);

    if (flap > 0) {
      context.fillStyle = bottom;
      context.fillRect(x, y + 5 - flap, 11, flap);
      context.fillStyle = '#111e2a50';
      context.fillRect(x, y + 5 - flap, 11, flap);
    }
  }

  function animate(now) {
    frame = undefined;

    for (const [tile, { start, flips, colorAt, duration = flapDuration }] of activeTiles) {
      if (now < start) continue;
      const elapsed = now - start;
      const step = Math.floor(elapsed / duration);
      if (step >= flips) {
        drawTile(tile, tile.color, tile.color);
        activeTiles.delete(tile);
        continue;
      }

      const phase = (elapsed % duration) / duration;
      const current = colorAt(step);
      const next = step + 1 === flips ? tile.color : colorAt(step + 1);

      if (phase < .5) {
        drawTile(tile, next, current, Math.round(5 * Math.cos(Math.PI * phase)));
      } else {
        drawTile(tile, next, next);
        context.fillStyle = '#111e2a80';
        context.fillRect(tile.x, tile.y + 6, 11, Math.round(5 * (1 - phase) * 2));
      }
    }

    if (activeTiles.size) frame = requestAnimationFrame(animate);
    else revealing = false;
  }

  function primeBoard() {
    for (const tile of tiles) {
      const color = reducedMotion.matches ? tile.color : palette[Math.floor(Math.random() * palette.length)];
      drawTile(tile, color, color);
    }
  }

  function reveal() {
    cancelAnimationFrame(frame);
    activeTiles.clear();
    lastBurst.clear();
    clearTimeout(restTimer);
    pointer = undefined;
    distanceSinceBurst = 0;
    revealing = !reducedMotion.matches;
    const now = performance.now();
    const duration = sectionTransition ? 140 : flapDuration;

    for (const tile of tiles) {
      if (revealing) {
        const offset = Math.floor(Math.random() * palette.length);
        drawTile(tile, palette[offset], palette[offset]);
        activeTiles.set(tile, {
          start: now + Math.random() * 200,
          flips: 3 + Math.floor(Math.random() * 14),
          duration,
          colorAt: step => palette[(offset + step) % palette.length],
        });
      } else {
        drawTile(tile, tile.color, tile.color);
      }
    }

    animate(now);
  }

  function ripple(event) {
    if (event.pointerType !== 'mouse' || revealing || reducedMotion.matches) return;

    const bounds = canvas.getBoundingClientRect();
    const { left, top, right, bottom, width, height } = bounds;
    const next = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    if (next.x < left || next.x >= right || next.y < top || next.y >= bottom) {
      clearTimeout(restTimer);
      pointer = undefined;
      distanceSinceBurst = 0;
      return;
    }

    const previous = pointer;
    const dx = previous ? next.x - previous.x : 0;
    const dy = previous ? next.y - previous.y : 0;
    const distance = Math.hypot(dx, dy);
    if (previous && !distance) return;

    pointer = next;
    clearTimeout(restTimer);
    const scale = Math.max(width / canvas.width, height / canvas.height);
    const style = getComputedStyle(canvas);
    const crop = {
      left,
      top,
      scale,
      offsetX: (width - canvas.width * scale) * parseFloat(style.getPropertyValue('--art-x')) / 100,
      offsetY: (height - canvas.height * scale) * parseFloat(style.getPropertyValue('--art-y')) / 100,
    };

    if (previous) {
      // Sample the whole segment so sparse pointer events still leave a trail.
      const spacing = tileSize * scale * 2.5;
      const speed = distance * 1000 / Math.max(8, next.time - previous.time);
      const duration = hoverDuration(speed);
      let traveled = spacing - distanceSinceBurst;
      for (; traveled <= distance; traveled += spacing) {
        const progress = traveled / distance;
        triggerRipple({
          x: previous.x + dx * progress,
          y: previous.y + dy * progress,
        }, crop, dx, dy, duration);
      }
      distanceSinceBurst = spacing - (traveled - distance);
    } else {
      triggerRipple(next, crop);
    }

    restTimer = setTimeout(() => {
      pointer = undefined;
      distanceSinceBurst = 0;
      if (distance && !revealing && !reducedMotion.matches) triggerRipple(next, crop);
    }, 150);
  }

  function hoverDuration(speed) {
    const range = maxHoverDuration - minHoverDuration;
    return minHoverDuration + range / (1 + (speed / 1100) ** 1.5);
  }

  function triggerRipple(
    { x: clientX, y: clientY },
    { left, top, scale, offsetX, offsetY },
    dx = 0,
    dy = 0,
    duration = maxHoverDuration,
  ) {
    const now = performance.now();
    const x = clientX - left;
    const y = clientY - top;
    const radius = 3.5;
    const distance = Math.hypot(dx, dy);
    const trail = distance ? radius / distance : 0;
    const column = (x - offsetX) / scale / tileSize - dx * trail;
    const row = (y - offsetY) / scale / tileSize - dy * trail;

    const nearbyTiles = [];
    for (let y = Math.max(0, Math.floor(row - radius)); y < Math.min(rows, row + radius); y++) {
      for (let x = Math.max(0, Math.floor(column - radius)); x < Math.min(columns, column + radius); x++) {
        if (Math.hypot(x + .5 - column, y + .5 - row) > radius) continue;
        const tile = tiles[y * columns + x];
        if (!activeTiles.has(tile) && !lastBurst.has(tile)) nearbyTiles.push(tile);
      }
    }

    // Four or five distinct tiles averages 40% more than the previous three.
    const count = Math.random() < .2 ? 5 : 4;
    lastBurst.clear();
    for (let i = 0; i < count && nearbyTiles.length; i++) {
      const pick = Math.floor(Math.random() * nearbyTiles.length);
      const tile = nearbyTiles[pick];
      nearbyTiles[pick] = nearbyTiles.at(-1);
      nearbyTiles.pop();
      lastBurst.add(tile);

      const offset = Math.floor(Math.random() * palette.length);
      const delay = i === 0 ? 0 : Math.random() * 100;
      activeTiles.set(tile, {
        start: now + delay,
        flips: 4,
        duration: (duration - delay) / 4,
        colorAt: step => step === 0 ? tile.color : palette[(offset + step) % palette.length],
      });
    }

    if (activeTiles.size && frame === undefined) frame = requestAnimationFrame(animate);
  }

  function setVisible(next, preview = false) {
    if (visible === next) return;
    visible = next;
    sectionTransition = preview;
    painting.hidden = !visible;
    if (!ready) return;

    if (visible) {
      reveal();
    } else {
      cancelAnimationFrame(frame);
      frame = undefined;
      clearTimeout(restTimer);
      activeTiles.clear();
      primeBoard();
    }
  }

  artwork.addEventListener('pointermove', event => {
    if (visible && ready && !painting.inert) ripple(event);
  });
  artwork.addEventListener('pointerleave', () => {
    clearTimeout(restTimer);
    pointer = undefined;
    distanceSinceBurst = 0;
  });
  reducedMotion.addEventListener('change', () => {
    if (ready) {
      if (visible) reveal();
      else primeBoard();
    }
  });

  image.addEventListener('load', () => {
    if (!context) return;

    const sample = document.createElement('canvas');
    sample.width = columns;
    sample.height = rows;
    const sampler = sample.getContext('2d');
    if (!sampler) return;

    sampler.drawImage(image, 0, 0, columns, rows);
    const { data } = sampler.getImageData(0, 0, columns, rows);

    for (let i = 0; i < data.length; i += 4) {
      const index = i / 4;
      tiles.push({
        x: (index % columns) * tileSize,
        y: Math.floor(index / columns) * tileSize,
        color: `rgb(${data[i]}, ${data[i + 1]}, ${data[i + 2]})`,
      });
    }

    ready = true;
    if (visible) reveal();
    else primeBoard();
    canvas.classList.add('ready');
  });

  image.src = source;
  return {
    panel,
    setVisible,
    setPreview(progress) {
      const preview = progress !== null;
      painting.classList.toggle('painting--preview', preview);
      painting.inert = preview;
      const blend = Math.min(1, (progress ?? 0) / .5);
      painting.style.opacity = preview ? blend * blend * (3 - 2 * blend) : '';
    },
  };
}

// Embedded samples let canvas read pixels when index.html is opened from disk.
const waveSample = 'data:image/png;base64,' +
  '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' +
  '8oEPy6Pewruw+TVVSGRTSmVqbm7PXs1y611kXFuJRX/0yzMrV1dvtPRAHVQKqYfv3XvH7XN7JzPFOM/evPlubbv3+3/xi2Ipd/tcAUXpZhts0nvorvmj88l2' +
  '38buXzmXwG7HSFdPLzcnClkk7UePLt55cFGKRLDe0ALkS9gH324Na63B7QuVSo62sEMwgvywH13dmqpkklG0afvVavX1196GxLA/XBGmkkX0yQKIsTA39fnP' +
  'PZZOJnASA301y3Z/+avXri6vgl6FtRA2qHzDDubLqZmiOF+JxzO59ORiKlsCNKCS187cPHm1YQxH125stVu9sXL2ibt2jU+XEBL2jyVLGUW3DP7P//QbeVS5' +
  '9d6lGw00xyzTMl1s5drnb7TQCZkrRxAoqs2BaZixKPeL9+o7A/exe/Yi2Yo40XErIzIM8oPj+dhDisiIr3ytOSznk1guInFoOz6fjq5udxBsW0O9jL2pVGJz' +
  'o4Y0i4YpNtjROdozXZgupfbetu+tMxuvvH25mEts1YcA/OFDS9lMam19C4DOp5TbZopLleih6QiqHzY7k5laikSia9ut9tBarrbz2fjQYer1bsS3n/7kHc88' +
  'effZmvnGudqDu/Oz4+mOZg1tn+1svAvqUW32fvDsB9W23h2ZALHuMrIk4zTPlx5bOrKQGhleszO6c6kUsEoqnSrmkogaUDqpnWUurjYMn1kYy242B7pmwG6M' +
  'KObiSm+g75stNvs6WrMonk3bvbnVQuM5EhHHC9ntau25F968vLpj+3w2nw84qaRYDywlL620jl/q3HHbfKc/GgyN/YsTyahw/vKqPhx+9fFdu8ZTTZ1TClPx' +
  'wjjO9nSH5lDVAV2s8O1LO0fmsmPZ2JFdxUohfm178OL76zuN/neeXJocy4ws9JFQpthsd/0Eth95UcSC1rb7lzf6GppvUTlfzM6OpefHMzAjYIsEgMq5pjko' +
  'HrIRMYLGIB4ShJHpnr62PTWexTbMenMw0J1MXD64Z7LXGTZUC3soPdXE1nUiruyZzDW7o81Gt6Najx2a0RxWHWhnLm9cWW18dHXz+toOiFlMYh/em4mIPgIf' +
  'sUsQTyYA+U8mo34g3nlo76GDu6VkWoHORO795Z0fvnlzYLggP0fnsofn80tTGTkio9lW76r/9/hyPip+6aFd6LOYtHErNvvGmeUa2775NrSLtAdaCnZCx8dw' +
  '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' +
  'AABJRU5ErkJggg==';

const sunflowersSample = 'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAADsAAABQCAIAAAAodJp9AAAAAXNSR0IArs4c6QAAAERlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAAB' +
  'AAEAAKACAAQAAAABAAAAO6ADAAQAAAABAAAAUAAAAAD3jw9bAAABzGlUWHRYTUw6Y29tLmFkb2JlLnhtcAAAAAAAPHg6eG1wbWV0YSB4bWxuczp4PSJhZG9i' +
  'ZTpuczptZXRhLyIgeDp4bXB0az0iWE1QIENvcmUgNi4wLjAiPgogICA8cmRmOlJERiB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjIt' +
  'cmRmLXN5bnRheC1ucyMiPgogICAgICA8cmRmOkRlc2NyaXB0aW9uIHJkZjphYm91dD0iIgogICAgICAgICAgICB4bWxuczpleGlmPSJodHRwOi8vbnMuYWRv' +
  'YmUuY29tL2V4aWYvMS4wLyI+CiAgICAgICAgIDxleGlmOkNvbG9yU3BhY2U+MTwvZXhpZjpDb2xvclNwYWNlPgogICAgICAgICA8ZXhpZjpQaXhlbFhEaW1l' +
  'bnNpb24+ODI4PC9leGlmOlBpeGVsWERpbWVuc2lvbj4KICAgICAgICAgPGV4aWY6UGl4ZWxZRGltZW5zaW9uPjExMTg8L2V4aWY6UGl4ZWxZRGltZW5zaW9u' +
  'PgogICAgICA8L3JkZjpEZXNjcmlwdGlvbj4KICAgPC9yZGY6UkRGPgo8L3g6eG1wbWV0YT4KNG+l4gAAKzlJREFUaAUte1mTJNd1Xua9N/eszFq7eu+e7tkx' +
  'CzYSIDaSIAlLFi1Zomw5HLZkP+jRD/abH/wP/KII+8kRkhwK22HZpkmJi0iAIEBQAAfLDIAZzNL7WtW1V1bueXPxlw33TM/UknXz3HPP8p3vnBL/+D/8xe/9' +
  '4e9wHheFUAi0wH+CgH/SrMjLh3iM/0T8FjleEPEKFUWJ4eLymiQrprFYVUlDL5I0EwtGBCHJcSkux2dpVi6ApUQvztJcIJQQEctlCxbRWJEVNM0LnpdLxZmQ' +
  'pKQQi4ZamFohk/KmokhKacrblgvmRGeiWF6dYWGsgxWKQsRLgoDryweFADHPhS5FJHiKF0WB0SJNy5UggExxTY4VhALXZ0FWilT+EQsiZkzEUiTgAs+LICZU' +
  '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';

const boards = [
  createBoard(document.querySelector('#intro'), waveSample,
    ['#243651', '#456980', '#688e9f', '#b5b7a9', '#d1b992', '#e4d9bd']),
  createBoard(document.querySelector('#projects'), sunflowersSample,
    ['#234477', '#6f9bb8', '#345840', '#8c9c65', '#be8936', '#eed681']),
];

let lockedIndex = -1;
let previewIndex = -1;
let previousScrollY = window.scrollY;
let scrollDirection = 0;
const pendingHides = new Map();

function cancelPendingHide(index) {
  clearTimeout(pendingHides.get(index));
  pendingHides.delete(index);
}

function clearPreview() {
  if (previewIndex < 0) return;
  const index = previewIndex;
  const board = boards[index];
  previewIndex = -1;
  board.setPreview(0);
  pendingHides.set(index, setTimeout(() => {
    board.setVisible(false);
    board.setPreview(null);
    pendingHides.delete(index);
  }, 150));
}

function visibleHeight(panel) {
  const { top, bottom } = panel.getBoundingClientRect();
  return Math.max(0, Math.min(window.innerHeight, bottom) - Math.max(0, top));
}

function settleBoard() {
  if (wheelFrame !== undefined) return;

  const heights = boards.map(({ panel }) => visibleHeight(panel));
  const mostVisible = Math.max(...heights);
  if (!mostVisible) return;

  const candidates = heights.flatMap((height, index) => mostVisible - height <= 1 ? [index] : []);
  const index = scrollDirection > 0 ? candidates.at(-1) : candidates[0];
  const panel = boards[index].panel;
  const end = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const top = Math.max(0, Math.min(end, window.scrollY + panel.getBoundingClientRect().top));
  const spansSections = heights.filter(height => height > 1).length > 1;

  // Keep tall sections readable on short screens, but settle any gap between sections.
  if ((spansSections || panel.offsetHeight <= window.innerHeight + 2) && Math.abs(top - window.scrollY) > 2) {
    if (!reducedMotion.matches) {
      startScroll(top, true);
      return;
    }
    window.scrollTo({ top, behavior: 'instant' });
  }

  if (index === lockedIndex) {
    clearPreview();
    return;
  }

  const incoming = boards[index];
  const wasPreviewing = index === previewIndex;
  if (!wasPreviewing) clearPreview();
  cancelPendingHide(index);

  incoming.setVisible(true, lockedIndex >= 0 && !reducedMotion.matches);
  incoming.setPreview(null);
  boards[lockedIndex]?.setVisible(false);
  previewIndex = -1;
  lockedIndex = index;
}

function previewBoard() {
  const direction = Math.sign(window.scrollY - previousScrollY);
  previousScrollY = window.scrollY;
  if (direction) scrollDirection = direction;
  if (reducedMotion.matches || lockedIndex < 0) return;

  const nextIndex = previewIndex >= 0 ? previewIndex : lockedIndex + direction;
  const next = boards[nextIndex];
  if (!next || nextIndex === lockedIndex) return;

  const coverage = visibleHeight(next.panel) / window.innerHeight;
  if (previewIndex !== nextIndex) {
    if (coverage < .02) return;
    cancelPendingHide(nextIndex);
    previewIndex = nextIndex;
    next.setPreview(0);
    next.setVisible(true, true);
  }

  next.setPreview(coverage);
}

let wheelFrame;
let wheelTarget;
let wheelPosition;
let lastWheelFrame;
let settlingScroll = false;

function startScroll(target, settling = false) {
  wheelTarget = target;
  wheelPosition = window.scrollY;
  settlingScroll = settling;
  lastWheelFrame = performance.now();
  wheelFrame = requestAnimationFrame(followWheel);
}

function followWheel(now) {
  const elapsed = Math.min(32, now - lastWheelFrame);
  lastWheelFrame = now;
  const remaining = wheelTarget - wheelPosition;

  if (Math.abs(remaining) <= 1) {
    window.scrollTo({ top: wheelTarget, behavior: 'instant' });
    wheelFrame = undefined;
    settlingScroll = false;
    previewBoard();
    settleBoard();
    return;
  }

  const timeConstant = settlingScroll ? 155 : 115;
  const ease = 1 - Math.exp(-elapsed / timeConstant);
  const speedLimit = window.innerHeight * (settlingScroll ? 1.05 : 1.9) * elapsed / 1000;
  wheelPosition += Math.sign(remaining) * Math.min(Math.abs(remaining) * ease, speedLimit);
  window.scrollTo({ top: wheelPosition, behavior: 'instant' });
  wheelFrame = requestAnimationFrame(followWheel);
}

window.addEventListener('wheel', event => {
  if (reducedMotion.matches || event.ctrlKey || event.shiftKey || !event.cancelable ||
      !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;

  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
  const limit = document.documentElement.scrollHeight - window.innerHeight;
  const start = wheelFrame === undefined || settlingScroll ? window.scrollY : wheelTarget;
  const target = Math.max(0, Math.min(limit, start + event.deltaY * unit));
  if (target === start && wheelFrame === undefined) return;

  event.preventDefault();
  if (settlingScroll) stopWheel();
  if (wheelFrame === undefined) startScroll(target);
  else wheelTarget = target;
}, { passive: false });

function stopWheel() {
  if (wheelFrame === undefined) return;
  cancelAnimationFrame(wheelFrame);
  wheelFrame = undefined;
  settlingScroll = false;
}

window.addEventListener('pointerdown', stopWheel, { passive: true });
window.addEventListener('keydown', stopWheel);
reducedMotion.addEventListener('change', stopWheel);

let scrollTimer;
const hasScrollEnd = 'onscrollend' in document;
window.addEventListener('scroll', () => {
  previewBoard();
  if (!hasScrollEnd) {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(settleBoard, 90);
  }
}, { passive: true });
document.addEventListener('scrollend', settleBoard);
window.addEventListener('pageshow', settleBoard);
window.addEventListener('resize', settleBoard);
settleBoard();
