const STORAGE_KEY = 'deckcember-v2';

const emptyState = () => ({
  commanders: [null, null],
  companion: null,
  cards: Array(10).fill(null),
  description: '',
  link: '',
});

let state = (() => {
  try {
    return { ...emptyState(), ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
  } catch {
    return emptyState();
  }
})();

let activeSlot = null;
let lastResults = [];
let toastTimer;

const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[char]));

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  render();
}

function cardName(card) {
  return card?.name || '';
}

function cardImage(card) {
  return card?.image || '';
}

function setCard(slotKey, card) {
  if (slotKey === 'commander0' || slotKey === 'commander1') {
    state.commanders[Number(slotKey.slice(-1))] = card;
  } else if (slotKey === 'companion') {
    state.companion = card;
  } else {
    state.cards[Number(slotKey.slice(4))] = card;
  }
  saveState();
}

function createSlot(card, key, label) {
  const element = document.createElement('div');
  element.className = 'card-slot';
  element.tabIndex = 0;
  element.setAttribute('role', 'button');
  element.setAttribute('aria-label', card ? `Change ${label}: ${card.name}` : `Choose ${label}`);

  if (card) {
    element.innerHTML = `<img src="${escapeHtml(cardImage(card))}" alt="${escapeHtml(cardName(card))}">
      <button class="remove" type="button" aria-label="Remove ${escapeHtml(label)}">×</button>
      <button class="slot-arts" type="button">Arts</button>`;
    element.querySelector('.remove').onclick = (event) => {
      event.stopPropagation();
      setCard(key, null);
    };
    element.querySelector('.slot-arts').onclick = (event) => {
      event.stopPropagation();
      activeSlot = key;
      openArts(card.name);
    };
  } else {
    element.innerHTML = `<div class="slot-empty"><strong>${escapeHtml(label)}</strong><span>＋ Add card</span></div>`;
  }

  element.onclick = () => openSearch(key, label);
  element.onkeydown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openSearch(key, label);
    }
  };
  return element;
}

function formatMessage() {
  const commanders = state.commanders.filter(Boolean).map(cardName);
  const commanderLines = commanders.length > 1
    ? ['**Commanders:**', ...commanders]
    : [`**Commander:** ${commanders[0] || '[Commander]'}`];
  const lines = [...commanderLines];

  if (state.companion) lines.push('', `**Companion**: ${cardName(state.companion)}`);
  lines.push(
    '',
    `**Description:** ${state.description.trim() || '[Description]'}`,
    '',
    '**Cards:**',
    ...state.cards.map((card, index) => cardName(card) || `[card ${index + 1}]`),
  );

  if (state.link.trim()) lines.push('', `**Link:** ${state.link.trim()}`);
  return lines.join('\n');
}

function render() {
  $('description').value = state.description;
  $('link').value = state.link;

  const commanderSlots = $('commanders');
  commanderSlots.replaceChildren(
    createSlot(state.commanders[0], 'commander0', 'Commander'),
    createSlot(state.commanders[1], 'commander1', 'Second commander'),
    createSlot(state.companion, 'companion', 'Companion (optional)'),
  );

  const exampleSlots = $('examples');
  exampleSlots.replaceChildren(...state.cards.map((card, index) =>
    createSlot(card, `card${index}`, `Card ${index + 1}`)));
  $('preview').textContent = formatMessage();
}

function openSearch(slotKey, label) {
  activeSlot = slotKey;
  $('search-title').textContent = `Choose ${label}`;
  $('back-search').hidden = true;
  $('search-note').textContent = slotKey === 'companion'
    ? 'Showing cards with the companion keyword.'
    : 'Select a card image, or choose Arts to see other printings.';
  $('search-input').value = '';
  $('search-controls').hidden = slotKey === 'companion';
  $('results').innerHTML = '<div class="status">Loading cards…</div>';
  $('modal').hidden = false;

  if (slotKey === 'companion') {
    loadCards('is:companion', { order: 'name', unique: 'cards' });
  } else {
    lastResults = [];
    $('results').innerHTML = '<div class="status">Search by card name or rules text.</div>';
    $('search-input').focus();
  }
}

function closeSearch() {
  $('modal').hidden = true;
}

function imageUrl(card) {
  return card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || '';
}

function showCards(cards, allowArts = true) {
  const results = $('results');
  results.replaceChildren();
  const available = cards.filter((card) => imageUrl(card)).slice(0, 40);

  if (!available.length) {
    results.innerHTML = '<div class="status">No card art found.</div>';
    return;
  }

  for (const card of available) {
    const image = imageUrl(card);
    const tile = document.createElement('div');
    tile.className = 'result';
    tile.innerHTML = `<button class="result-pick" type="button" aria-label="Select ${escapeHtml(card.name)}">
        <img crossorigin="anonymous" src="${escapeHtml(image)}" alt="">
        <span class="result-name">${escapeHtml(card.name)}</span>
      </button>`;

    tile.querySelector('.result-pick').onclick = () => {
      setCard(activeSlot, { name: card.name, image });
      closeSearch();
    };

    if (allowArts) {
      const artsButton = document.createElement('button');
      artsButton.type = 'button';
      artsButton.className = 'result-arts';
      artsButton.textContent = 'Arts';
      artsButton.onclick = () => openArts(card.name);
      tile.append(artsButton);
    }

    results.append(tile);
  }
}

async function loadCards(query, options = {}, allowArts = true) {
  $('results').innerHTML = '<div class="status">Searching…</div>';
  const params = new URLSearchParams({ ...options, q: query });

  try {
    const response = await fetch(`https://api.scryfall.com/cards/search?${params}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.details || 'Search failed.');
    if (allowArts) lastResults = data.data || [];
    showCards(data.data || [], allowArts);
  } catch (error) {
    $('results').innerHTML = `<div class="status">${escapeHtml(error.message || 'Could not contact Scryfall.')}</div>`;
  }
}

function openArts(cardName) {
  $('search-title').textContent = `Choose art · ${cardName}`;
  $('search-controls').hidden = true;
  $('back-search').hidden = false;
  $('search-note').textContent = 'Choose a printing of this card.';
  $('modal').hidden = false;
  loadCards(`!"${cardName}"`, { order: 'released', unique: 'art' }, false);
}

async function searchCards() {
  const query = $('search-input').value.trim();
  if (query.length < 2) {
    $('results').innerHTML = '<div class="status">Enter at least two characters.</div>';
    return;
  }
  $('search-title').textContent = 'Search cards';
  $('search-note').textContent = 'Select a card image, or choose Arts to see other printings.';
  $('back-search').hidden = true;
  loadCards(query, { order: 'name', unique: 'cards' });
}

function backToSearch() {
  $('search-title').textContent = activeSlot === 'companion'
    ? 'Choose Companion (optional)'
    : 'Search cards';
  $('back-search').hidden = true;
  $('search-controls').hidden = activeSlot === 'companion';
  $('search-note').textContent = activeSlot === 'companion'
    ? 'Showing cards with the companion keyword.'
    : 'Select a card image, or choose Arts to see other printings.';
  if (lastResults.length) showCards(lastResults);
  else if (activeSlot === 'companion') loadCards('is:companion', { order: 'name', unique: 'cards' });
  else $('results').innerHTML = '<div class="status">Search by card name or rules text.</div>';
}

function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2500);
}

async function copyText() {
  const text = formatMessage();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    document.body.append(textarea);
    textarea.select();
    document.execCommand('copy');
    textarea.remove();
  }
  showToast('Deck text copied');
}

async function copyPng() {
  if (!state.commanders.some(Boolean) || state.cards.some((card) => !card)) {
    showToast('Choose a commander and all 10 cards first');
    return;
  }

  const button = $('copy-png');
  button.disabled = true;
  button.textContent = 'Preparing…';

  try {
    const leaders = [
      ...state.commanders.filter(Boolean),
      ...(state.companion ? [state.companion] : []),
    ];
    const leaderRow = $('export-leaders');
    leaderRow.replaceChildren();
    const grid = $('export-cards');
    grid.replaceChildren();

    for (const card of leaders) {
      const tile = document.createElement('div');
      tile.className = 'export-card export-leader';
      tile.innerHTML = `<img crossorigin="anonymous" src="${escapeHtml(cardImage(card))}" alt="">
        <p>${escapeHtml(cardName(card))}</p>`;
      leaderRow.append(tile);
    }

    for (const card of state.cards) {
      const tile = document.createElement('div');
      tile.className = 'export-card';
      tile.innerHTML = `<img crossorigin="anonymous" src="${escapeHtml(cardImage(card))}" alt="">
        <p>${escapeHtml(cardName(card))}</p>`;
      grid.append(tile);
    }

    await Promise.all([...leaderRow.querySelectorAll('img'), ...grid.querySelectorAll('img')]
      .map((image) => image.decode().catch(() => {})));
    const canvas = await html2canvas($('export-stage'), {
      useCORS: true,
      scale: 1,
      backgroundColor: '#121212',
    });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not create PNG');

    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('Clipboard unavailable');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Card image copied');
    } catch {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'deckcember-cards.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('PNG downloaded');
    }
  } catch (error) {
    showToast(error.message || 'Could not create card image');
  } finally {
    button.disabled = false;
    button.textContent = 'Copy cards as PNG';
  }
}

$('description').oninput = (event) => {
  state.description = event.target.value;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  $('preview').textContent = formatMessage();
};
$('link').oninput = (event) => {
  state.link = event.target.value;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  $('preview').textContent = formatMessage();
};
$('search').onclick = searchCards;
$('search-input').onkeydown = (event) => {
  if (event.key === 'Enter') searchCards();
  if (event.key === 'Escape') closeSearch();
};
$('back-search').onclick = backToSearch;
$('close').onclick = closeSearch;
$('modal').onclick = (event) => {
  if (event.target === $('modal')) closeSearch();
};
$('copy-text').onclick = copyText;
$('copy-png').onclick = copyPng;
$('reset').onclick = () => {
  state = emptyState();
  localStorage.removeItem(STORAGE_KEY);
  render();
};

render();
