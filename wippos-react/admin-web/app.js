const state = {
  token: localStorage.getItem('wippos_admin_token') || sessionStorage.getItem('wippos_admin_token') || '',
  user: null,
  reports: [],
  summary: null,
  config: null,
  filters: {
    branchId: '',
    dateFrom: '',
    dateTo: '',
  },
  filtersOpen: false,
  pairingOpen: false,
};

const app = document.getElementById('app');

const money = (value) => `$${Number(value || 0).toFixed(2)}`;
const inputDate = (value) => {
  const date = value ? new Date(value) : new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const today = () => inputDate(new Date());
const startOfWeek = () => {
  const date = new Date();
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return inputDate(date);
};
const startOfMonth = () => {
  const date = new Date();
  date.setDate(1);
  return inputDate(date);
};

const paymentMethodLabel = (value) => ({
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  TRANSFER: 'Transferencia',
  CREDIT: 'Crédito',
}[value] || value || 'Sin definir');

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

// eslint-disable-next-line no-unused-vars
const formatDate = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
};

const setStatus = (message, isError = false) => {
  const node = document.getElementById('status');
  if (!node) return;
  node.textContent = message || '';
  node.className = `status${isError ? ' error' : ''}`;
};

const copyText = async (value, successMessage) => {
  try {
    await navigator.clipboard.writeText(value);
    setStatus(successMessage || 'Copiado correctamente.');
  } catch {
    setStatus('No se pudo copiar automáticamente.', true);
  }
};

const api = async (path, options = {}) => {
  const headers = {
    ...(options.headers || {}),
  };

  if (state.token) {
    headers.authorization = `Bearer ${state.token}`;
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({ error: 'Error inesperado' }));
    throw new Error(payload.error || 'Error inesperado');
  }

  return response.json();
};

const aggregateTopProducts = () => {
  const map = new Map();
  state.reports.forEach((report) => {
    (report.breakdown?.topProducts || []).forEach((item) => {
      const key = `${item.sku || ''}:${item.name || ''}`;
      const current = map.get(key) || {
        name: item.name || 'Producto',
        sku: item.sku || '-',
        quantity: 0,
        total: 0,
      };
      current.quantity += Number(item.quantity || 0);
      current.total += Number(item.total || 0);
      map.set(key, current);
    });
  });

  return [...map.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);
};

const aggregateBranches = () => {
  const map = new Map();
  state.reports.forEach((report) => {
    const key = report.branchId || 'sin-sucursal';
    const current = map.get(key) || {
      branchId: report.branchId || 'Sin sucursal',
      businessName: report.businessName || 'WipPos',
      reportsCount: 0,
      netSales: 0,
      grossSales: 0,
      totalReturned: 0,
      salesCount: 0,
      lastReceivedAt: '',
    };
    current.reportsCount += 1;
    current.netSales += Number(report.summary?.netSales || 0);
    current.grossSales += Number(report.summary?.grossSales || 0);
    current.totalReturned += Number(report.summary?.totalReturned || 0);
    current.salesCount += Number(report.summary?.salesCount || 0);

    if (!current.lastReceivedAt || String(report.receivedAt).localeCompare(current.lastReceivedAt) > 0) {
      current.lastReceivedAt = report.receivedAt;
    }

    map.set(key, current);
  });

  return [...map.values()].sort((a, b) => b.netSales - a.netSales);
};

const aggregatePaymentMethods = () => {
  const methods = {};
  state.reports.forEach((report) => {
    (report.breakdown?.salesByMethod || []).forEach((row) => {
      const key = row.paymentMethod || 'SIN DEFINIR';
      methods[key] ??= { label: paymentMethodLabel(key), total: 0, count: 0 };
      methods[key].total += Number(row.total || 0);
      methods[key].count += Number(row.count || 0);
    });
  });
  return Object.values(methods).sort((a, b) => b.total - a.total);
};

const setPresetRange = (preset) => {
  if (preset === 'today') {
    state.filters.dateFrom = today();
    state.filters.dateTo = today();
  }
  if (preset === 'week') {
    state.filters.dateFrom = startOfWeek();
    state.filters.dateTo = today();
  }
  if (preset === 'month') {
    state.filters.dateFrom = startOfMonth();
    state.filters.dateTo = today();
  }
};

const activePreset = () => {
  if (state.filters.dateFrom === today() && state.filters.dateTo === today()) return 'today';
  if (state.filters.dateFrom === startOfWeek() && state.filters.dateTo === today()) return 'week';
  if (state.filters.dateFrom === startOfMonth() && state.filters.dateTo === today()) return 'month';
  return '';
};

const renderLogin = () => {
  app.innerHTML = `
    <section class="login-shell">
      <div class="login-brand">
        <p class="eyebrow">Panel web</p>
        <h1>WipPos</h1>
        <p>Consulta cortes enviados desde escritorio, compara sucursales y conecta nuevos equipos desde cualquier dispositivo.</p>
      </div>
      <form class="login-card card" id="loginForm">
        <div class="field">
          <label for="email">Correo</label>
          <input id="email" type="text" autocomplete="username" />
        </div>
        <div class="field">
          <label for="password">Contraseña</label>
          <input id="password" type="password" autocomplete="current-password" />
        </div>
        <label class="remember-row">
          <input id="rememberMe" type="checkbox" />
          <span>Recordarme</span>
        </label>
        <button type="submit">Entrar al portal</button>
        <div id="status" class="status"></div>
      </form>
    </section>
  `;

  document.getElementById('loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const rememberMe = document.getElementById('rememberMe').checked;
    setStatus('Entrando...');
    try {
      const payload = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      state.token = payload.token;
      state.user = payload.user;
      localStorage.removeItem('wippos_admin_token');
      sessionStorage.removeItem('wippos_admin_token');
      if (rememberMe) {
        localStorage.setItem('wippos_admin_token', state.token);
      } else {
        sessionStorage.setItem('wippos_admin_token', state.token);
      }
      await bootstrapDashboard();
    } catch (error) {
      setStatus(error.message, true);
    }
  });
};

const renderOverview = (branches, topProducts, paymentMethods) => {
  const summary = state.summary || {
    reportsCount: 0,
    grossSales: 0,
    netSales: 0,
    totalReturned: 0,
    salesCount: 0,
  };
  // eslint-disable-next-line no-unused-vars
  const recentReports = state.reports
    .slice()
    .sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt)))
    .slice(0, 5);

  return `
    <section class="content-grid">
      <section class="kpi-grid">
        <article class="card metric primary">
          <span class="metric-label">Venta neta</span>
          <strong>${money(summary.netSales)}</strong>
          <small>${summary.salesCount} tickets en el periodo</small>
        </article>
        <article class="card metric">
          <span class="metric-label">Venta bruta</span>
          <strong>${money(summary.grossSales)}</strong>
          <small>${summary.reportsCount} cortes recibidos</small>
        </article>
        <article class="card metric">
          <span class="metric-label">Devoluciones</span>
          <strong>${money(summary.totalReturned)}</strong>
          <small>Resumen consolidado</small>
        </article>
        <article class="card metric">
          <span class="metric-label">Cortes recibidos</span>
          <strong>${summary.reportsCount}</strong>
          <small>En el periodo seleccionado</small>
        </article>
      </section>

      <section class="card section-card">
        <div class="section-head">
          <div>
            <p class="section-kicker">Cobro</p>
            <h2>Ventas por método</h2>
            <p class="section-copy">Muestra de forma simple cómo se está cobrando en el negocio.</p>
          </div>
        </div>
        <div class="stack-list">
          ${paymentMethods.length ? paymentMethods.map((row) => `
            <div class="stack-row">
              <div>
                <strong>${escapeHtml(row.label)}</strong>
                <p>${row.count} movimientos</p>
              </div>
              <span>${money(row.total)}</span>
            </div>
          `).join('') : '<div class="empty-mini">Todavía no hay ventas por método en este rango.</div>'}
        </div>
      </section>

      <section class="card section-card">
        <div class="section-head">
          <div>
            <p class="section-kicker">Productos</p>
            <h2>Productos más vendidos</h2>
            <p class="section-copy">Una lista corta para saber rápido qué se está moviendo más.</p>
          </div>
        </div>
        <div class="stack-list">
          ${topProducts.length ? topProducts.slice(0, 5).map((item) => `
            <div class="stack-row">
              <div>
                <strong>${escapeHtml(item.name)}</strong>
                <p>${Number(item.quantity || 0)} piezas · ${escapeHtml(item.sku)}</p>
              </div>
              <span>${money(item.total)}</span>
            </div>
          `).join('') : '<div class="empty-mini">Todavía no hay suficiente información para mostrar productos destacados.</div>'}
        </div>
      </section>
    </section>
  `;
};

const renderPairingModal = () => `
  <div class="modal-backdrop" id="pairingBackdrop">
    <div class="modal-card">
      <div class="modal-head">
        <div>
          <p class="eyebrow">Emparejamiento</p>
          <h2>Conectar escritorio</h2>
          <p class="section-copy">Copia estos datos y pégalos en WipPos Escritorio, dentro de Configuración &gt; Reporte web.</p>
        </div>
        <button id="closePairingBtn" class="secondary">Cerrar</button>
      </div>
      <div class="modal-grid">
        <div class="field">
          <label>Endpoint</label>
          <div class="copy-row">
            <input id="pairEndpoint" readonly value="${escapeHtml(state.config?.reportsEndpoint || '')}" />
            <button id="copyEndpointBtn" class="secondary">Copiar</button>
          </div>
        </div>
        <div class="field">
          <label>Clave de conexión</label>
          <div class="copy-row">
            <input id="pairApiKey" readonly value="${escapeHtml(state.config?.reportsApiKey || '')}" />
            <button id="copyApiKeyBtn" class="secondary">Copiar</button>
          </div>
          <div class="inline-actions">
            <button id="regenApiKeyBtn" class="ghost">Generar nueva clave</button>
          </div>
        </div>
        <div class="field">
          <label>Sucursal del portal</label>
          <div class="copy-row">
            <input id="pairBranchName" readonly value="${escapeHtml(state.config?.branchName || 'Sucursal principal')}" />
            <button id="copyBranchNameBtn" class="secondary">Copiar</button>
          </div>
        </div>
        <div class="field">
          <label>Sucursal sugerida</label>
          <div class="copy-row">
            <input id="pairBranch" readonly value="${escapeHtml(state.config?.suggestedBranchId || 'main-branch')}" />
            <button id="copyBranchBtn" class="secondary">Copiar</button>
          </div>
        </div>
      </div>
      <div class="steps">
        <strong>Pasos</strong>
        <p>1. En el cliente de escritorio entra a Configuración.</p>
        <p>2. Abre la pestaña Reporte web.</p>
        <p>3. Activa el envío de resumen diario.</p>
        <p>4. Pega el endpoint, la clave y la sucursal.</p>
        <p>5. Guarda la configuración y cierra turno para enviar el primer corte.</p>
      </div>
      <div class="reset-block">
        <strong>Reiniciar portal</strong>
        <p>Elimina todos los registros enviados desde escritorio y deja el portal limpio para empezar de nuevo.</p>
        <button id="resetReportsBtn" class="danger">Eliminar todos los registros</button>
      </div>
    </div>
  </div>
`;

const renderDashboard = () => {
  const branches = aggregateBranches();
  const topProducts = aggregateTopProducts();
  const paymentMethods = aggregatePaymentMethods();
  const content = renderOverview(branches, topProducts, paymentMethods);

  app.innerHTML = `
    <section class="dashboard-shell">
      <header class="hero card">
        <div class="hero-top">
          <div class="hero-copy">
            <p class="eyebrow">${escapeHtml(state.config?.branchName || 'Sucursal principal')}</p>
            <h1>WipPos</h1>
          </div>
          <div class="hero-actions">
            <button id="pairDesktopBtn" class="icon-btn secondary" aria-label="Configuración de conexión" title="Configuración de conexión"><span class="icon-only">⚙</span><span class="btn-label">Configuración</span></button>
            <button id="refreshData" class="icon-btn ghost" aria-label="Refrescar" title="Refrescar"><span class="icon-only">↻</span><span class="btn-label">Refrescar</span></button>
            <button id="logoutBtn" class="icon-btn danger" aria-label="Cerrar sesión" title="Cerrar sesión"><span class="icon-only">⇥</span><span class="btn-label">Cerrar sesión</span></button>
          </div>
        </div>
      </header>

      <section class="filters card">
        <button id="toggleFilters" class="accordion-btn ghost" aria-expanded="${state.filtersOpen ? 'true' : 'false'}">
          <span>Filtros</span>
          <span class="accordion-icon">${state.filtersOpen ? '−' : '+'}</span>
        </button>
        <div class="filters-panel ${state.filtersOpen ? 'open' : ''}">
          <div class="filters-top">
            <div class="field">
              <label for="dateFrom">Desde</label>
              <input id="dateFrom" type="date" value="${escapeHtml(state.filters.dateFrom)}" />
            </div>
            <div class="field">
              <label for="dateTo">Hasta</label>
              <input id="dateTo" type="date" value="${escapeHtml(state.filters.dateTo)}" />
            </div>
          </div>
          <div class="filters-actions">
            <button id="applyFilters">Filtrar</button>
            <button class="${activePreset() === 'today' ? 'tab-btn active chip-btn' : 'secondary chip-btn'}" data-range="today">Hoy</button>
            <button class="${activePreset() === 'week' ? 'tab-btn active chip-btn' : 'secondary chip-btn'}" data-range="week">Esta semana</button>
            <button class="${activePreset() === 'month' ? 'tab-btn active chip-btn' : 'secondary chip-btn'}" data-range="month">Este mes</button>
          </div>
        </div>
        <div id="status" class="status"></div>
      </section>

      ${content}

      ${state.pairingOpen ? renderPairingModal() : ''}
    </section>
  `;

  document.getElementById('toggleFilters').addEventListener('click', () => {
    state.filtersOpen = !state.filtersOpen;
    renderDashboard();
  });

  document.getElementById('applyFilters').addEventListener('click', async () => {
    state.filters.dateFrom = document.getElementById('dateFrom').value;
    state.filters.dateTo = document.getElementById('dateTo').value;
    await loadReports();
  });

  document.querySelectorAll('[data-range]').forEach((node) => {
    node.addEventListener('click', async () => {
      setPresetRange(node.dataset.range);
      renderDashboard();
      await loadReports();
    });
  });

  document.getElementById('pairDesktopBtn').addEventListener('click', () => {
    state.pairingOpen = true;
    renderDashboard();
  });

  document.getElementById('refreshData').addEventListener('click', loadReports);
  document.getElementById('logoutBtn').addEventListener('click', () => {
    localStorage.removeItem('wippos_admin_token');
    sessionStorage.removeItem('wippos_admin_token');
    state.token = '';
    state.user = null;
    renderLogin();
  });

  if (state.pairingOpen) {
    document.getElementById('closePairingBtn').addEventListener('click', () => {
      state.pairingOpen = false;
      renderDashboard();
    });

    document.getElementById('pairingBackdrop').addEventListener('click', (event) => {
      if (event.target.id === 'pairingBackdrop') {
        state.pairingOpen = false;
        renderDashboard();
      }
    });

    document.getElementById('copyEndpointBtn').addEventListener('click', () => copyText(state.config?.reportsEndpoint || '', 'Endpoint copiado.'));
    document.getElementById('copyApiKeyBtn').addEventListener('click', () => copyText(state.config?.reportsApiKey || '', 'Clave copiada.'));
    document.getElementById('copyBranchNameBtn').addEventListener('click', () => copyText(state.config?.branchName || 'Sucursal principal', 'Nombre de sucursal copiado.'));
    document.getElementById('copyBranchBtn').addEventListener('click', () => copyText(state.config?.suggestedBranchId || 'main-branch', 'Sucursal copiada.'));
    document.getElementById('regenApiKeyBtn').addEventListener('click', async () => {
      const payload = await api('/api/config/reports-key/regenerate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      state.config = {
        ...(state.config || {}),
        reportsApiKey: payload.reportsApiKey,
      };
      setStatus('Nueva clave generada correctamente.');
      renderDashboard();
    });
    document.getElementById('resetReportsBtn').addEventListener('click', async () => {
      const confirmed = window.confirm('Se eliminarán todos los registros sincronizados desde escritorio. Esta acción no se puede deshacer. ¿Deseas continuar?');
      if (!confirmed) return;
      try {
        await api('/api/reports/reset', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        });
        state.reports = [];
        state.summary = {
          reportsCount: 0,
          grossSales: 0,
          netSales: 0,
          totalReturned: 0,
          salesCount: 0,
        };
        state.pairingOpen = false;
        renderDashboard();
        setStatus('Se eliminaron todos los registros del portal.');
      } catch (error) {
        setStatus(error.message, true);
      }
    });
  }
};

const loadReports = async () => {
  const params = new URLSearchParams();
  params.set('branchId', state.config?.suggestedBranchId || 'main-branch');
  if (state.filters.dateFrom) params.set('dateFrom', state.filters.dateFrom);
  if (state.filters.dateTo) params.set('dateTo', state.filters.dateTo);

  setStatus('Cargando información...');

  try {
    const payload = await api(`/api/reports/daily?${params.toString()}`);
    state.reports = payload.reports || [];
    state.summary = payload.summary || null;
    renderDashboard();
    setStatus(state.reports.length
      ? `Se encontraron ${state.reports.length} registros.`
      : 'No hay movimientos para los filtros seleccionados.');
  } catch (error) {
    setStatus(error.message, true);
  }
};

const bootstrapDashboard = async () => {
  try {
    state.config = await api('/api/config');
    const me = await api('/api/auth/me');
    state.user = me.user;
    if (!state.filters.dateFrom || !state.filters.dateTo) {
      setPresetRange('today');
    }
    renderDashboard();
    await loadReports();
  } catch (error) {
    localStorage.removeItem('wippos_admin_token');
    sessionStorage.removeItem('wippos_admin_token');
    state.token = '';
    state.user = null;
    renderLogin();
    setStatus(error.message, true);
  }
};

if (state.token) {
  bootstrapDashboard();
} else {
  renderLogin();
}
