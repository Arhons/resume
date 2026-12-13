const root = document.documentElement;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const motionButton = document.querySelector('#motion');
const themeButton = document.querySelector('#theme');
const menu = document.querySelector('#menu');
const mobileNav = document.querySelector('#mobile-nav');
const section = document.querySelector('#experience');
const articles = [...section.querySelectorAll('article')];
const stage = section.querySelector('.deck');
const tabs = section.querySelector('.project-tabs');
const modes = section.querySelector('.switch');
const controls = stage.querySelectorAll('button');
const statusText = section.querySelector('[role=status]');
const mobile = matchMedia('(max-width: 700px)');
let current = 0;
let userView;
let deck;

function getPreference(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function savePreference(key, value) {
  try { localStorage.setItem(key, value); } catch { /* Preferences still work for this visit. */ }
}

function setLabel(button, label) {
  button.hidden = false;
  button.title = label;
  button.setAttribute('aria-label', label);
}

function setTheme(dark) {
  root.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]').content = dark ? '#101914' : '#f8f8f2';
  setLabel(themeButton, dark ? 'Включить светлую тему' : 'Включить тёмную тему');
}

function setMotion(enabled) {
  root.classList.toggle('paused', !enabled);
  root.classList.toggle('motion-enabled', enabled);
  setLabel(motionButton, enabled ? 'Приостановить анимацию' : 'Включить анимацию');
  if (!enabled) deck?.moveTo(current, false);
}

setTheme(getPreference('resume-theme') === 'dark');
themeButton.onclick = () => {
  setTheme(!root.classList.contains('dark'));
  savePreference('resume-theme', root.classList.contains('dark') ? 'dark' : 'light');
};
setMotion(!motionPreference.matches && getPreference('resume-animation') !== 'off');
motionButton.onclick = () => {
  setMotion(root.classList.contains('paused'));
  savePreference('resume-animation', root.classList.contains('paused') ? 'off' : 'on');
};
motionPreference.onchange = () => setMotion(!motionPreference.matches && getPreference('resume-animation') !== 'off');

const hero = document.querySelector('.hero');
hero.onpointermove = event => {
  if (root.classList.contains('paused') || event.pointerType !== 'mouse') return;
  const bounds = hero.getBoundingClientRect();
  hero.style.setProperty('--shift-x', ((event.clientX - bounds.x) / bounds.width - .5) * 21 + 'px');
  hero.style.setProperty('--shift-y', ((event.clientY - bounds.y) / bounds.height - .5) * 15 + 'px');
};
hero.onpointerleave = () => {
  hero.style.removeProperty('--shift-x');
  hero.style.removeProperty('--shift-y');
};

mobileNav.replaceChildren(...[...document.querySelector('header nav').children].map(link => link.cloneNode(true)));
menu.hidden = false;
function toggleMenu(open) {
  mobileNav.hidden = !open;
  menu.setAttribute('aria-expanded', String(open));
}
menu.onclick = () => toggleMenu(mobileNav.hidden);
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) toggleMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !mobileNav.hidden) {
    toggleMenu(false);
    menu.focus();
  }
});
matchMedia('(max-width: 820px)').onchange = () => toggleMenu(false);

function selectProject(index, animate = true) {
  const size = articles.length;
  const next = (index + size) % size;
  const distance = (next - current + size) % size;
  section.style.setProperty('--from', distance > size / 2 ? '-16px' : '16px');
  current = next;
  articles.forEach((article, i) => {
    article.classList.toggle('selected', current === i);
    tabs.children[i].setAttribute('aria-current', String(current === i));
  });
  const number = String(current + 1).padStart(2, '0');
  stage.querySelector('output').textContent = number + ' / ' + String(size).padStart(2, '0');
  statusText.textContent = 'Проект ' + (current + 1) + ' из ' + size + '. ' + articles[current].querySelector('h3').textContent;
  deck?.moveTo(current, animate);
  if (animate) {
    history.replaceState(null, '', '#' + articles[current].id);
    if (articles[current].getBoundingClientRect().top < 0) {
      section.scrollIntoView({behavior: 'instant'});
    }
  }
}

function setView(view) {
  const cards = view === 'cards';
  section.classList.toggle('cards', cards);
  stage.hidden = tabs.hidden = !cards;
  for (const button of modes.children) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
  if (cards) {
    deck.resize();
    deck.moveTo(current, false);
  }
}

function followProjectLink() {
  const index = articles.findIndex(article => location.hash === '#' + article.id);
  if (index < 0) return;
  selectProject(index, false);
  const target = section.classList.contains('cards') ? section : articles[index];
  target.scrollIntoView({ behavior: 'instant' });
}

function setupProjects() {
  const allowMotion = () => !root.classList.contains('paused');
  deck = createProjectDeck(stage.querySelector('canvas'), articles, selectProject, allowMotion);
  if (!deck) return;
  modes.hidden = false;
  for (const button of modes.children) {
    button.onclick = () => {
      userView = button.dataset.view;
      setView(userView);
    };
  }
  articles.forEach((article, i) => {
    const button = document.createElement('button');
    button.textContent = article.dataset.tab;
    button.setAttribute('aria-controls', article.id);
    button.onclick = () => selectProject(i);
    tabs.append(button);
  });
  controls[0].onclick = () => selectProject(current - 1);
  controls[1].onclick = () => selectProject(current + 1);
  section.onkeydown = event => {
    if (stage.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    selectProject(current + (event.key === 'ArrowRight' ? 1 : -1));
    if (!stage.contains(event.target)) tabs.children[current].focus({preventScroll: true});
  };
  selectProject(0, false);
  setView(mobile.matches ? 'list' : 'cards');
  mobile.onchange = () => setView(userView || (mobile.matches ? 'list' : 'cards'));
  window.addEventListener('hashchange', followProjectLink);
  window.addEventListener('load', followProjectLink);
}

const branches = [...document.querySelectorAll('.tree details')];
const expandButton = document.querySelector('.tree-bar button');
function syncTree() {
  expandButton.textContent = branches.every(item => item.open) ? 'Свернуть всё' : 'Развернуть всё';
}
expandButton.hidden = false;
expandButton.onclick = () => {
  const expand = branches.some(item => !item.open);
  branches.forEach(item => item.open = expand);
  syncTree();
};
branches.forEach(item => item.addEventListener('toggle', syncTree));

const matches = document.querySelector('#matches');
const skills = document.querySelectorAll('[data-projects]');
skills.forEach(skill => {
  skill.onclick = event => {
    const active = skill.getAttribute('aria-pressed') === 'true';
    skills.forEach(item => item.setAttribute('aria-pressed', 'false'));
    matches.replaceChildren();
    if (active) return;
    skill.setAttribute('aria-pressed', 'true');
    const name = document.createElement('strong');
    name.textContent = skill.textContent;
    matches.append(name);
    for (const id of skill.dataset.projects.split(' ')) {
      const link = document.createElement('a');
      link.textContent = document.getElementById(id).dataset.tab + ' ↗';
      link.href = '#' + id;
      matches.append(link);
    }
    if (mobile.matches) {
      skill.closest('details').append(matches);
      matches.scrollIntoView({block: 'nearest'});
    }
    if (event.detail === 0) matches.querySelector('a').focus();
  };
});

mobile.addEventListener('change', () => {
  document.querySelector('#skills > div:first-child').append(matches);
});

let closedBranches = [];
window.addEventListener('beforeprint', () => {
  closedBranches = branches.filter(item => !item.open);
  closedBranches.forEach(item => item.open = true);
});
window.addEventListener('afterprint', () => {
  closedBranches.forEach(item => item.open = false);
  syncTree();
});
document.querySelectorAll('[data-print]').forEach(button => button.onclick = () => window.print());

const observer = new IntersectionObserver(items => {
  for (const item of items) {
    if (!item.isIntersecting) continue;
    item.target.classList.add('in-view');
    observer.unobserve(item.target);
  }
});
document.querySelectorAll('.split').forEach(section => observer.observe(section));

// Until enhancement succeeds all five articles remain readable in their original markup.
setupProjects();
