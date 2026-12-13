// Card artwork is drawn once at high resolution, then projected into the moving deck.
function createProjectDeck(canvas, projects, onSelect, motionAllowed) {
  const context = canvas.getContext('2d');
  if (!context) return null;

  const palettes = {
    'build-cycle-audit': ['#092e27', '#197151', '#b9ef86'],
    'site-outreach': ['#191c48', '#514a96', '#c4bfff'],
    speech: ['#571f0b', '#c2542a', '#ffd77e'],
    recsys: ['#3b122d', '#984367', '#ffbcce'],
    'rag-pdd': ['#102845', '#246390', '#8ee7fb']
  };
  const fullTurn = Math.PI * 2;
  const count = projects.length;
  const wrap = index => (index % count + count) % count;
  const width = 1000;
  const height = 704;
  const spacing = 562;
  let covers = [];
  let position = 0;
  let destination = 0;
  let frame = 0;
  let drag = null;

  function makeCover(project, index) {
    const { mark, field, caption } = project.dataset;
    const [dark, mid, light] = palettes[project.id];
    const cover = document.createElement('canvas');
    cover.width = 800;
    cover.height = 1000;
    const brush = cover.getContext('2d');
    brush.beginPath();
    brush.roundRect(0, 0, 800, 1000, 38);
    brush.clip();
    const gradient = brush.createLinearGradient(60, 30, 670, 1050);
    gradient.addColorStop(0, mid);
    gradient.addColorStop(.4, dark);
    gradient.addColorStop(.68, dark);
    gradient.addColorStop(1, mid);
    brush.fillStyle = gradient;
    brush.fillRect(0, 0, 800, 1000);
    const glow = brush.createRadialGradient(170, 1140, 20, 170, 1140, 515);
    glow.addColorStop(0, light);
    glow.addColorStop(1, light + '00');
    brush.fillStyle = glow;
    brush.fillRect(0, 0, 800, 1000);

    // Rotated ellipses form a different guilloche pattern for each project.
    brush.save();
    brush.translate(400, 498);
    brush.strokeStyle = light;
    for (let i = 0; i < 136; i++) {
      const angle = fullTurn * i / 136;
      const wave = Math.sin(angle * (index + 3));
      brush.beginPath();
      brush.ellipse(0, 0, 317 + wave * 32, 215 + wave * 24, angle + .2, 0, fullTurn);
      brush.lineWidth = 1.65;
      brush.globalAlpha = .23 + .18 * Math.cos(angle * 2);
      brush.stroke();
    }
    brush.restore();
    brush.fillStyle = '#fffef3';
    brush.textAlign = 'center';
    brush.textBaseline = 'middle';
    brush.font = 'italic 460 169px "Source Serif", Georgia, serif';
    brush.fillText(mark, 395, 485, 414);
    brush.textAlign = 'left';
    brush.font = '580 34px Manrope, sans-serif';
    brush.fillText(field, 48, 73);
    brush.font = '400 28px "Plex Mono", monospace';
    brush.fillText(caption.toUpperCase(), 48, 920);
    brush.textAlign = 'right';
    brush.fillText(String(index + 1).padStart(2, '0'), 748, 73);
    return cover;
  }

  function drawCover(offset) {
    const distance = Math.abs(offset);
    if (distance > 1.48) return;
    const cover = covers[wrap(Math.round(position + offset))];
    const warp = Math.min(1, distance);
    const cardWidth = 476 - 42 * warp;
    const left = width / 2 + offset * spacing - cardWidth / 2;
    context.globalAlpha = 1 - .16 * warp;
    if (distance < .001) {
      context.drawImage(cover, left, 52, cardWidth, 600);
      return;
    }
    // Project successive strips to curve the outer edges towards the viewer.
    const slices = Math.ceil(cardWidth * canvas.width / width);
    const projectedLeft = Math.round(left * canvas.width / width);
    const pixel = width / canvas.width;
    for (let i = 0; i < slices; i++) {
      if (projectedLeft + i < 0 || projectedLeft + i >= canvas.width) continue;
      const t = i / slices;
      const outer = offset > 0 ? t : 1 - t;
      const h = 600 * (1 - .32 * warp + 1.85 * warp ** 3 * outer ** 2);
      context.drawImage(cover, t * 800, 0, 800 / slices, 1000,
        (projectedLeft + i) * pixel, (height - h) / 2, pixel, h);
    }
  }

  function paint() {
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    context.clearRect(0, 0, width, height);
    const center = Math.round(position);
    for (let i = center - 1; i <= center + 1; i++) drawCover(i - position);
  }

  function resize() {
    if (!canvas.clientWidth) return;
    const resolution = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * resolution);
    canvas.height = Math.round(canvas.clientHeight * resolution);
    paint();
  }

  function moveTo(index, animate = true) {
    drag = null;
    cancelAnimationFrame(frame);
    // Take the shortest path, including the transition from the last item to the first.
    const delta = index - position;
    destination = index - Math.round(delta / count) * count;
    const start = position;
    const started = performance.now();
    function step(now) {
      const elapsed = Math.max(0, now - started);
      const progress = animate && motionAllowed() ? Math.min(1, elapsed / 530) : 1;
      position = start + (destination - start) * (1 - (1 - progress) ** 4);
      paint();
      if (progress < 1) frame = requestAnimationFrame(step);
    }
    step(started);
  }

  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    cancelAnimationFrame(frame);
    drag = { id: event.pointerId, x: event.clientX, start: position };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId || !motionAllowed()) return;
    const travel = (event.clientX - drag.x) / (canvas.clientWidth * spacing / width);
    position = drag.start - Math.max(-1, Math.min(1, travel));
    paint();
  });
  canvas.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const difference = event.clientX - drag.x;
    const fraction = (event.clientX - canvas.getBoundingClientRect().left) / canvas.clientWidth;
    let direction = 0;
    if (Math.abs(difference) > 30) direction = -Math.sign(difference);
    else if (fraction < .25 || fraction > .75) direction = Math.sign(fraction - .5);
    onSelect(wrap(destination + direction));
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (drag?.id === event.pointerId) moveTo(wrap(destination));
  });

  covers = projects.map(makeCover);
  new ResizeObserver(resize).observe(canvas);
  document.fonts.ready.then(() => {
    covers = projects.map(makeCover);
    resize();
  });
  return { moveTo, resize };
}
