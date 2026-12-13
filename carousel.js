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
    return { cover, flare: makeFlare(cover), mid, light };
  }

  // Bake the soft, colour-separated version once per cover. Only the outer
  // columns sample it, so the lettering in the middle stays sharp.
  const flareScale = .14;
  const padding = 8;
  function makeFlare(cover) {
    const flare = document.createElement('canvas');
    flare.width = Math.round(cover.width * flareScale) + 2 * padding;
    flare.height = Math.round(cover.height * flareScale) + 2 * padding;
    const { width, height } = flare;
    const blur = flare.getContext('2d');
    blur.imageSmoothingQuality = 'high';
    blur.filter = 'blur(1.8px) brightness(1.2)';
    blur.drawImage(cover, padding, padding, width - 2 * padding, height - 2 * padding);
    blur.filter = 'none';

    // Scale each channel about the optical centre to give highlights a fringe.
    const layer = flare.cloneNode();
    const tint = layer.getContext('2d');
    const result = flare.cloneNode();
    const mix = result.getContext('2d');
    mix.globalCompositeOperation = 'lighter';
    for (const [channel, scale] of [['#f00', 1.08], ['#0f0', 1], ['#00f', .94]]) {
      tint.globalCompositeOperation = 'source-over';
      tint.clearRect(0, 0, width, height);
      tint.drawImage(flare, 0, 0);
      tint.drawImage(flare, width * (1 - scale) / 2, height * (1 - scale) / 2, width * scale, height * scale);
      tint.globalCompositeOperation = 'multiply';
      tint.fillStyle = channel;
      tint.fillRect(0, 0, width, height);
      mix.drawImage(layer, 0, 0);
    }
    mix.globalCompositeOperation = 'destination-in';
    mix.drawImage(flare, 0, 0);
    return result;
  }

  // Card widths are world units. The outer edge travels backwards first.
  // X, depth and yaw in degrees, sampled every tenth of a card interval.
  const path = [
    [0, 0, 0], [.14, .13, 15], [.315, .27, 32], [.49, .405, 51],
    [.635, .545, 70], [.765, .68, 90], [.956, .8, 112],
    [1.145, 1, 135], [1.295, 1.18, 155], [1.43, 1.32, 172],
    [1.55, 1.39, 180], [1.68, 1.39, 180], [1.83, 1.39, 180],
    [2, 1.39, 180], [2.19, 1.39, 180], [2.4, 1.39, 180], [2.63, 1.39, 180]
  ];

  // Interpolate neighbouring poses with continuous velocity at the joins.
  function poseAt(distance) {
    const n = Math.floor(distance * 10);
    const t = distance * 10 - n;
    const a = path[n], b = path[n + 1];
    return a.map((v, k) => {
      const prev = n ? path[n - 1][k] : -b[k];
      const next = path[n + 2][k];
      const enter = (b[k] - prev) / 2;
      const exit = (next - v) / 2;
      return v + (b[k] - v) * t * t * (3 - 2 * t)
        + t * (1 - t) * (enter * (1 - t) - exit * t);
    });
  }

  const focal = 2.87;
  let unit;
  let columns = [];
  function glow(x, y, radiusX, radiusY, mid, light, strength) {
    context.save();
    context.translate(x, y);
    context.scale(radiusX, radiusY);
    const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, light + 'd0');
    gradient.addColorStop(.48, mid + '84');
    gradient.addColorStop(.8, mid + '20');
    gradient.addColorStop(1, mid + '00');
    context.globalAlpha = strength;
    context.fillStyle = gradient;
    context.fillRect(-1, -1, 2, 2);
    context.restore();
  }

  function drawCover({ cover, flare, mid, light }, offset) {
    const distance = Math.abs(offset);
    if (distance >= 1.5) return;
    const [x, z, degrees] = poseAt(distance);
    const side = Math.sign(offset);
    const yaw = side * Math.min(180, degrees) * Math.PI / 180;
    const dx = Math.cos(yaw) / 2, dz = Math.sin(yaw) / 2;
    const scaleL = focal / (focal + z - dz);
    const scaleR = focal / (focal + z + dz);
    const left = (side * x - dx) * scaleL;
    const right = (side * x + dx) * scaleR;
    const span = right - left;
    if (Math.abs(span) * unit < .5) return;

    // Reflections follow the front face and disappear as it turns edge-on.
    if (span > 0) {
      const cx = canvas.width / 2 + (left + right) * unit / 2;
      const radius = unit * (.09 + .84 * span);
      for (const y of [.065, .935]) {
        glow(cx, y * canvas.height, radius, canvas.height * .071, mid, light, .74 * span);
      }
    }

    // Project the two vertical edges. A negative span naturally reveals the back.
    // Interpolate reciprocal depth so the lettering follows the plane in perspective.
    const sampleWidth = cover.width * scaleL * scaleR / (unit * Math.abs(span));
    for (let i = 0; i < columns.length; i++) {
      const { ray, stretch, blur } = columns[i];
      const t = (ray - left) / span;
      const inside = t >= 0 && t <= 1;
      if (!inside && (!blur || t < -.12 || t > 1.12)) continue;
      const scale = scaleL + (scaleR - scaleL) * t;
      const u = t * scaleR / scale;
      const h = 1.25 * unit * scale * stretch;
      const sample = Math.min(cover.width, sampleWidth / (scale * scale));
      const sx = u * cover.width - sample / 2;
      const top = (canvas.height - h) / 2;
      if (inside && blur < 1) {
        context.globalAlpha = 1 - blur ** 4;
        context.drawImage(cover, Math.min(cover.width - sample, Math.max(0, sx)), 0, sample, cover.height, i, top, 1, h);
      }
      if (blur > 0) {
        const bleed = h * padding / (cover.height * flareScale);
        context.globalAlpha = blur;
        context.drawImage(flare, padding + sx * flareScale, 0, sample * flareScale, flare.height, i, top - bleed, 1, h + 2 * bleed);
        context.globalAlpha = 1;
      }
    }
  }

  function paint() {
    if (!columns.length || !canvas.clientWidth) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const center = Math.round(position);
    for (const i of [center - 1, center + 1, center]) {
      drawCover(covers[wrap(i)], i - position);
    }
  }

  function resize() {
    if (!canvas.clientWidth) return;
    const resolution = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
    canvas.width = Math.round(canvas.clientWidth * resolution);
    canvas.height = Math.round(canvas.clientHeight * resolution);
    unit = canvas.width * .36;
    // Bend the outer edges of the view without bending cards in the centre.
    columns = Array.from({length: canvas.width}, (_, i) => {
      const x = (i + .5 - canvas.width / 2) / unit;
      const edge = Math.max(0, (Math.abs(x) - 1) / .39);
      const blend = Math.min(1, Math.max(0, (Math.abs(x) - .93) / .37));
      const blur = blend * blend * (3 - 2 * blend);
      return { ray: x - Math.sign(x) * .215 * edge ** 2, stretch: 1 + .43 * edge ** 1.6, blur };
    });
    paint();
  }

  // Accelerate through the edge-on turn, then coast to the resting angle.
  function spin(seconds) {
    if (seconds >= 3.65) return 1;
    if (seconds < .6) {
      const t = seconds / .6;
      return t * t * (.39 + .63 * t - .535 * t * t);
    }
    const t = seconds - .6;
    return 1 - .515 * Math.exp(-1.43 * t) * (1 - (t / 3.05) ** 3);
  }

  function moveTo(index, animate = true) {
    const release = drag;
    drag = null;
    cancelAnimationFrame(frame);
    const start = position;
    const started = performance.now();
    const moving = animate && motionAllowed();
    const previous = destination;
    // Repeated clicks advance from the requested card, even mid-turn.
    // Drags and direct links instead use the closest copy on the ring.
    const anchor = moving && !release?.moved ? previous : start;
    destination = index + Math.round((anchor - index) / count) * count;
    if (!moving) {
      position = destination;
      paint();
      return;
    }
    // Button turns settle just past centre. A direct drag snaps squarely into place.
    const snap = release?.moved || previous === destination;
    const target = snap ? destination : destination + .06;
    const speed = release?.speed || 0;
    const pace = Math.max(1, Math.abs(target - start) / 2);
    if (start === target) return;
    function step(now) {
      const t = Math.max(0, now - started) / 1000;
      if (snap) {
        // Critically damped snap, with the pointer's release velocity.
        const gap = start - target;
        position = target + (gap + (speed + 10 * gap) * t) * Math.exp(-10 * t);
        if (t >= 1.1) position = target;
      } else {
        const progress = spin(t * pace);
        position = progress === 1 ? target : start + (target - start) * progress;
      }
      paint();
      if (position !== target) frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  }

  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    cancelAnimationFrame(frame);
    drag = { id: event.pointerId, x: event.clientX, start: position, time: event.timeStamp, speed: 0, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = drag.x - event.clientX;
    if (!drag.moved && Math.abs(dx) < 5) return;
    drag.moved = true;
    if (!motionAllowed()) return;
    const next = drag.start + dx / (canvas.clientWidth * .42);
    const dt = Math.max(8, event.timeStamp - drag.time);
    const speed = (next - position) * 1000 / dt;
    drag.speed = Math.max(-4, Math.min(4, .55 * drag.speed + .45 * speed));
    drag.time = event.timeStamp;
    position = next;
    paint();
  });
  canvas.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const difference = drag.x - event.clientX;
    const fraction = (event.clientX - canvas.getBoundingClientRect().left) / canvas.clientWidth;
    let target = destination;
    if (drag.moved && motionAllowed()) {
      if (event.timeStamp - drag.time > 90) drag.speed = 0;
      target = Math.round(position + drag.speed * .1);
      if (target === Math.round(drag.start) && Math.abs(difference) > 30) target += Math.sign(difference);
    } else if (Math.abs(difference) > 30) {
      target += Math.sign(difference);
    } else if (!drag.moved && (fraction < .25 || fraction > .75)) {
      target += Math.sign(fraction - .5);
    }
    onSelect(wrap(target));
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (drag?.id === event.pointerId) {
      drag.speed = 0;
      moveTo(wrap(destination));
    }
  });

  covers = projects.map(makeCover);
  new ResizeObserver(resize).observe(canvas);
  document.fonts.ready.then(() => {
    covers = projects.map(makeCover);
    resize();
  });
  return { moveTo, resize };
}
