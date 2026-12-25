const GAS_URL = 'https://script.google.com/macros/s/AKfycbxwL2YyMhdlmX8ZUXSAb9RugruuMZ48rHV9R7FYcQ7MtLDY3hyHWW2v3kmakwVp5Nlj/exec';
const tg = window.Telegram?.WebApp;
let cachedHistory = null;

// Точка входа (запускается автоматически после парсинга DOM благодаря атрибуту defer)
function initApp() {
  if (tg) {
    tg.ready();
    tg.expand();
  }

  setupTabs();
  setupGroup('ritual-group');
  setupGroup('anxiety-group');
  setupGroup('period-group', (btn) => {
    if (cachedHistory) {
      renderStats(cachedHistory, btn.dataset.days);
    }
  });

  document.getElementById('send-btn').addEventListener('click', handleFormSubmit);
}

// Переключение вкладок
document.querySelectorAll('.tab-btn').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    tg.HapticFeedback?.selectionChanged();

    const target = tab.dataset.tab;
    document.getElementById('form-screen').style.display = target === 'form' ? 'block' : 'none';
    document.getElementById('stats-screen').style.display = target === 'stats' ? 'block' : 'none';

    if (target === 'stats') loadHistory();
  });
});

// Инициализация групп кнопок
function setupGroup(groupId, onSelect) {
  const buttons = document.querySelectorAll(`#${groupId} button`);
  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      buttons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      tg.HapticFeedback?.selectionChanged();
      if (onSelect) onSelect(btn);
    });
  });
}

setupGroup('ritual-group');
setupGroup('anxiety-group');
setupGroup('period-group', (btn) => {
  if (cachedHistory) renderStats(cachedHistory, btn.dataset.days);
});

// Отправка формы + запуск дыхательного таймера
document.getElementById('send-btn').addEventListener('click', () => {
  const btn = document.getElementById('send-btn');
  btn.disabled = true;

  const payload = {
    ritual: document.querySelector('#ritual-group .active').dataset.val,
    thoughts: document.getElementById('thoughts').value.trim(),
    anxiety: document.querySelector('#anxiety-group .active').dataset.val
  };

  const url = `${GAS_URL}?initData=${encodeURIComponent(tg.initData)}`;

  fetch(url, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).catch(err => console.error(err));

  startBreathingSession();
});

// Дыхательный таймер 4-6 на 30 сек
function startBreathingSession() {
  document.getElementById('nav-tabs').style.display = 'none';
  document.getElementById('form-screen').style.display = 'none';
  document.getElementById('breath-screen').style.display = 'flex';

  const circle = document.getElementById('breath-circle');
  const phaseText = document.getElementById('breath-phase');
  const timerText = document.getElementById('breath-timer');
  let secondsLeft = 30;

  function runBreathCycle() {
    phaseText.textContent = 'Медленный вдох (4 сек)';
    circle.className = 'circle inhale';
    tg.HapticFeedback?.impactOccurred('light');

    setTimeout(() => {
      if (secondsLeft <= 0) return;
      phaseText.textContent = 'Длинный выдох (6 сек)';
      circle.className = 'circle exhale';
      tg.HapticFeedback?.impactOccurred('soft');
    }, 4000);
  }

  runBreathCycle();
  const cycleInterval = setInterval(() => {
    if (secondsLeft > 0) runBreathCycle();
  }, 10000);

  const countdown = setInterval(() => {
    secondsLeft--;
    timerText.textContent = `Осталось ${secondsLeft} сек`;

    if (secondsLeft <= 0) {
      clearInterval(countdown);
      clearInterval(cycleInterval);
      tg.HapticFeedback?.notificationOccurred('success');
      tg.close();
    }
  }, 1000);

  document.getElementById('skip-btn').addEventListener('click', () => {
    clearInterval(countdown);
    clearInterval(cycleInterval);
    tg.close();
  });
}

// Загрузка истории из GAS
async function loadHistory() {
  const container = document.getElementById('chart-container');
  if (cachedHistory) return;

  try {
    const url = `${GAS_URL}?initData=${encodeURIComponent(tg.initData)}`;
    const res = await fetch(url);
    const json = await res.json();

    if (json.error) {
      container.innerHTML = `<div class="status-msg">Ошибка доступа: откройте приложение из Telegram.</div>`;
      return;
    }

    cachedHistory = json.history || [];
    const activePeriod = document.querySelector('#period-group .active').dataset.days;
    renderStats(cachedHistory, activePeriod);
  } catch (e) {
    container.innerHTML = `<div class="status-msg">Не удалось загрузить статистику.</div>`;
  }
}

// Отрисовка статистики и SVG-графика
function renderStats(allData, period) {
  const container = document.getElementById('chart-container');
  const data = period === 'all' ? allData : allData.slice(-Number(period));

  if (!data.length) {
    document.getElementById('avg-anxiety').textContent = '—';
    document.getElementById('ritual-rate').textContent = '—';
    container.innerHTML = `<div class="status-msg">Пока нет записей за этот период.</div>`;
    return;
  }

  // Метрики
  const avg = (data.reduce((sum, item) => sum + item.anxiety, 0) / data.length).toFixed(1);
  const doneCount = data.filter(item => item.ritual === 'Да' || item.ritual === 'Частично').length;
  const rate = Math.round((doneCount / data.length) * 100);

  document.getElementById('avg-anxiety').textContent = `${avg} / 5`;
  document.getElementById('ritual-rate').textContent = `${rate}%`;

  if (data.length === 1) {
    container.innerHTML = `<div class="status-msg">Запись за ${data[0].date}: фон ${data[0].anxiety}/5. Добавьте еще один день, чтобы увидеть линию графика.</div>`;
    return;
  }

  // Параметры SVG
  const width = 320;
  const height = 160;
  const padLeft = 24;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getX = (i) => padLeft + (i / (data.length - 1)) * plotW;
  const getY = (val) => padTop + ((5 - val) / 4) * plotH;

  // Сетка уровней 1..5
  let gridHtml = '';
  for (let level = 1; level <= 5; level++) {
    const y = getY(level);
    gridHtml += `
      <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="3,3" />
      <text x="${padLeft - 8}" y="${y + 3}" font-size="10" text-anchor="end" fill="currentColor" opacity="0.55">${level}</text>
    `;
  }

  // Точки и полигоны
  const points = data.map((d, i) => ({
    x: getX(i),
    y: getY(d.anxiety),
    date: d.date,
    val: d.anxiety
  }));

  const polyPoints = points.map(p => `${p.x},${p.y}`).join(' ');
  const areaPoints = `${points[0].x},${padTop + plotH} ${polyPoints} ${points[points.length - 1].x},${padTop + plotH}`;

  const step = Math.ceil(data.length / 6);
  let dotsHtml = '';

  points.forEach((p, i) => {
    if (data.length <= 15 || i === 0 || i === points.length - 1) {
      dotsHtml += `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="var(--tg-theme-button-color, #3390ec)" />`;
    }
    if (i % step === 0 || i === points.length - 1) {
      dotsHtml += `<text x="${p.x}" y="${height - 6}" font-size="10" text-anchor="middle" fill="currentColor" opacity="0.55">${p.date}</text>`;
    }
  });

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" width="100%" style="display:block; overflow:visible;">
      <defs>
        <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--tg-theme-button-color, #3390ec)" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="var(--tg-theme-button-color, #3390ec)" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      ${gridHtml}
      <polygon points="${areaPoints}" fill="url(#areaGrad)" />
      <polyline fill="none" stroke="var(--tg-theme-button-color, #3390ec)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${polyPoints}" />
      ${dotsHtml}
    </svg>
  `;
}
