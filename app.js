(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const numberFormatter = new Intl.NumberFormat('zh-CN');
  const PAGE_SIZE = 50;

  const els = {
    gate: $('gate'),
    app: $('app'),
    unlockForm: $('unlockForm'),
    accessCode: $('accessCode'),
    unlockButton: $('unlockButton'),
    gateError: $('gateError'),
    lockButton: $('lockButton'),
    dataDate: $('dataDate'),
    metrics: $('metrics'),
    opsBars: $('opsBars'),
    channelBars: $('channelBars'),
    searchInput: $('searchInput'),
    opsFilter: $('opsFilter'),
    contactFilter: $('contactFilter'),
    resetFilters: $('resetFilters'),
    resultCount: $('resultCount'),
    companyRows: $('companyRows'),
    emptyState: $('emptyState'),
    pageSummary: $('pageSummary'),
    prevPage: $('prevPage'),
    nextPage: $('nextPage'),
    pageLabel: $('pageLabel'),
    scrim: $('scrim'),
    drawer: $('drawer'),
    drawerClose: $('drawerClose'),
    drawerStatus: $('drawerStatus'),
    drawerName: $('drawerName'),
    drawerDomain: $('drawerDomain'),
    drawerOps: $('drawerOps'),
    drawerContact: $('drawerContact'),
    drawerWebsite: $('drawerWebsite'),
    drawerModels: $('drawerModels'),
    drawerChannels: $('drawerChannels'),
  };

  const state = {
    sites: [],
    filtered: [],
    page: 0,
    query: '',
    ops: '',
    contact: '',
  };

  let payloadPromise = null;
  let currentSite = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function normalizeCode(value) {
    return value.trim().replace(/\s+/g, '').toUpperCase();
  }

  function fetchPayload() {
    if (!payloadPromise) {
      payloadPromise = fetch('data.enc.json', { cache: 'no-store' }).then((response) => {
        if (!response.ok) throw new Error('data-unavailable');
        return response.json();
      }).catch((error) => {
        payloadPromise = null;
        throw error;
      });
    }
    return payloadPromise;
  }

  async function decryptPayload(payload, passphrase) {
    if (!window.crypto || !window.crypto.subtle) throw new Error('crypto-unavailable');
    const salt = base64ToBytes(payload.salt);
    const iv = base64ToBytes(payload.iv);
    const ciphertext = base64ToBytes(payload.ciphertext);
    const baseKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt,
        iterations: Number(payload.iterations) || 310000,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      ciphertext
    );
    return JSON.parse(new TextDecoder().decode(plaintext));
  }

  function setGateError(message) {
    els.gateError.textContent = message;
    els.gateError.hidden = !message;
  }

  async function unlock(event) {
    event.preventDefault();
    const code = normalizeCode(els.accessCode.value);
    if (!code) {
      setGateError('请输入访问密码。');
      els.accessCode.focus();
      return;
    }
    setGateError('');
    els.unlockButton.disabled = true;
    els.unlockButton.textContent = '正在解密…';
    try {
      const payload = await fetchPayload();
      const data = await decryptPayload(payload, code);
      if (!data || !Array.isArray(data.sites)) throw new Error('invalid-payload');
      render(data);
      els.accessCode.value = '';
      els.gate.hidden = true;
      els.app.hidden = false;
      document.body.classList.remove('locked');
      window.scrollTo(0, 0);
      els.searchInput.focus();
    } catch (error) {
      if (error && error.message === 'data-unavailable') {
        setGateError('无法读取分享数据，请稍后再试。');
      } else if (error && error.message === 'crypto-unavailable') {
        setGateError('当前浏览器不支持解密，请使用新版浏览器打开。');
      } else {
        setGateError('访问密码不正确。请确认分享者提供的访问密码。');
      }
      els.accessCode.focus();
      els.accessCode.select();
    } finally {
      els.unlockButton.disabled = false;
      els.unlockButton.textContent = '进入工作台';
    }
  }

  function opsBadgeClass(status) {
    if (status === '已核实在营') return 'badge badge-good';
    if (status === '官网可访问，Claude 待核实') return 'badge badge-warn';
    if (status === '已确认停止模型调用' || status === '非 Claude 中转服务') return 'badge badge-danger';
    return 'badge badge-muted';
  }

  function contactBadgeClass(status) {
    if (status === '已找到官网公开入口') return 'badge badge-good';
    if (status === '已有联系线索，待复核') return 'badge badge-warn';
    if (status === '官网暂未核实' || status === '跳转域名待确认') return 'badge badge-danger';
    return 'badge badge-muted';
  }

  function channelStatusClass(status) {
    if (status === '官网已核实') return 'badge badge-good';
    if (status === '目录待复核' || status === '待核查' || status === '导入待核实') return 'badge badge-warn';
    if (status === '地址退信') return 'badge badge-danger';
    return 'badge badge-muted';
  }

  function prettyModel(slug) {
    if (!slug) return '';
    const parts = String(slug).toLowerCase().split('-');
    if (parts[0] === 'claude') parts.shift();
    const numbers = [];
    while (parts.length && /^\d+$/.test(parts[parts.length - 1])) numbers.unshift(parts.pop());
    const name = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
    const version = numbers.join('.');
    return ['Claude', name, version].filter(Boolean).join(' ');
  }

  function channelKindCounts(channels) {
    const counts = new Map();
    for (const channel of channels || []) {
      const kind = channel.kind || channel.type || '联系方式';
      counts.set(kind, (counts.get(kind) || 0) + 1);
    }
    return counts;
  }

  function channelSummary(channels) {
    const counts = [...channelKindCounts(channels).entries()].sort((a, b) => b[1] - a[1]);
    if (!counts.length) return '暂无公开渠道';
    const shown = counts.slice(0, 3).map(([kind, count]) => `${kind} ${count}`);
    if (counts.length > 3) shown.push(`+${counts.length - 3}`);
    return shown.join(' · ');
  }

  function renderMetrics(summary) {
    const metrics = [
      { label: '站点总数', value: numberFormatter.format(summary.total), note: '全部已收录公司', cls: '' },
      { label: '已核实在营', value: numberFormatter.format(summary.active), note: '公开页面确认 Claude 服务', cls: 'good' },
      { label: '官网公开入口', value: numberFormatter.format(summary.contact_found_active), note: '在营站点中有公开联系方式', cls: 'accent' },
      { label: '联系方式覆盖率', value: `${Number(summary.coverage || 0).toFixed(2)}%`, note: '已找到公开入口 / 已核实在营', cls: 'accent' },
    ];
    const fragment = document.createDocumentFragment();
    for (const metric of metrics) {
      const card = el('article', `metric-card ${metric.cls}`.trim());
      card.append(
        el('span', 'metric-label', metric.label),
        el('strong', 'metric-value', metric.value),
        el('span', 'metric-note', metric.note)
      );
      fragment.append(card);
    }
    els.metrics.replaceChildren(fragment);
  }

  function barRow(label, count, maxCount, className) {
    const row = el('div', `bar-row ${className || ''}`.trim());
    const labelNode = el('span', 'bar-label', label);
    labelNode.title = label;
    const track = el('span', 'bar-track');
    const fill = el('span', 'bar-fill');
    fill.style.width = `${Math.max(2, Math.round((count / Math.max(maxCount, 1)) * 100))}%`;
    track.append(fill);
    row.append(labelNode, track, el('span', 'bar-count', numberFormatter.format(count)));
    return row;
  }

  function renderBars(summary) {
    const opsEntries = Object.entries(summary.operations || {}).sort((a, b) => b[1] - a[1]);
    const opsMax = Math.max(1, ...opsEntries.map(([, count]) => count));
    const opsFragment = document.createDocumentFragment();
    for (const [label, count] of opsEntries) {
      let cls = '';
      if (label === '已核实在营') cls = 'good';
      else if (label === '官网可访问，Claude 待核实') cls = 'warn';
      else if (label === '已确认停止模型调用' || label === '非 Claude 中转服务') cls = 'danger';
      opsFragment.append(barRow(label, count, opsMax, cls));
    }
    els.opsBars.replaceChildren(opsFragment);

    const channelEntries = Object.entries(summary.channel_kinds || {}).sort((a, b) => b[1] - a[1]);
    const channelMax = Math.max(1, ...channelEntries.map(([, count]) => count));
    const channelFragment = document.createDocumentFragment();
    for (const [label, count] of channelEntries) {
      const cls = label === '邮箱' ? 'accent' : /^(微信|企业微信|微信入口)$/.test(label) ? 'good' : /^(QQ|QQ 群|客服 QQ)$/.test(label) ? 'warn' : '';
      channelFragment.append(barRow(label, count, channelMax, cls));
    }
    els.channelBars.replaceChildren(channelFragment);
  }

  function uniqueInOrder(values, preferredOrder) {
    const present = [...new Set(values)];
    const order = new Map(preferredOrder.map((value, index) => [value, index]));
    return present.sort((a, b) => {
      const ai = order.has(a) ? order.get(a) : 999;
      const bi = order.has(b) ? order.get(b) : 999;
      if (ai !== bi) return ai - bi;
      return String(a).localeCompare(String(b), 'zh-CN');
    });
  }

  function fillSelect(select, allLabel, values, preferredOrder) {
    const fragment = document.createDocumentFragment();
    const all = document.createElement('option');
    all.value = '';
    all.textContent = allLabel;
    fragment.append(all);
    for (const value of uniqueInOrder(values, preferredOrder)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      fragment.append(option);
    }
    select.replaceChildren(fragment);
  }

  function prepareFilters() {
    const sites = state.sites;
    fillSelect(
      els.opsFilter,
      '全部运营状态',
      sites.map((site) => site.operations),
      [
        '已核实在营', '官网可访问，Claude 待核实', '同运营方入口已归并',
        '存续暂无法判断', '域名归属待核实', '存续待核查',
        '已确认停止模型调用', '非 Claude 中转服务',
      ]
    );
    fillSelect(
      els.contactFilter,
      '全部联系方式状态',
      sites.map((site) => site.contact_status),
      [
        '已找到官网公开入口', '已有联系线索，待复核', '已查公开页面，未见联系方式',
        '官网暂未核实', '跳转域名待确认', '已核实邮箱退信', '待核查',
      ]
    );
    els.opsFilter.value = state.ops;
    els.contactFilter.value = state.contact;
  }

  function channelHref(channel) {
    const value = String(channel.value || '').trim();
    const kind = String(channel.kind || '');
    if (!value) return null;
    if (/^(https?:\/\/|mailto:|tel:)/i.test(value)) return value;
    if (kind.includes('邮箱') || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
    }
    if (kind === 'Telegram' && /^t\.me\//i.test(value)) return `https://${value}`;
    if (kind === '企业电话' && /^[\d+()\-\s]+$/.test(value)) return `tel:${value.replace(/[^\d+]/g, '')}`;
    if (/^https?:\/\//i.test(value)) return value;
    return null;
  }

  function openDrawer(site) {
    currentSite = site;
    const contactStatus = site.contact_status || '待核查';
    els.drawerStatus.textContent = contactStatus;
    els.drawerStatus.className = contactBadgeClass(contactStatus);
    els.drawerName.textContent = site.name;
    els.drawerDomain.textContent = site.key;
    const website = site.website || `https://${site.key}`;
    els.drawerDomain.href = website;
    els.drawerWebsite.textContent = website;
    els.drawerWebsite.href = website;
    els.drawerOps.textContent = site.operations || '存续待核查';
    els.drawerContact.textContent = contactStatus;

    const modelFragment = document.createDocumentFragment();
    if (site.models && site.models.length) {
      for (const model of site.models) {
        modelFragment.append(el('span', 'model-tag', prettyModel(model)));
      }
    } else {
      modelFragment.append(el('span', 'channel-empty', '未列出公开模型'));
    }
    els.drawerModels.replaceChildren(modelFragment);

    const channelFragment = document.createDocumentFragment();
    if (site.channels && site.channels.length) {
      for (const channel of site.channels) {
        const item = el('div', 'channel-item');
        const top = el('div', 'channel-top');
        top.append(el('span', 'channel-kind', channel.kind || channel.type || '联系方式'));
        if (channel.business) top.append(el('span', 'badge badge-accent', '商务用途'));
        if (channel.status) top.append(el('span', channelStatusClass(channel.status), channel.status));
        const value = el('div', 'channel-value');
        const href = channelHref(channel);
        const rawValue = String(channel.value || '');
        if (href) {
          const link = document.createElement('a');
          link.href = href;
          link.textContent = rawValue;
          link.target = '_blank';
          link.rel = 'noopener noreferrer nofollow';
          value.append(link);
        } else if (rawValue) {
          value.append(el('code', '', rawValue));
        } else {
          value.append(el('span', 'channel-empty', '暂无内容'));
        }
        item.append(top, value);
        channelFragment.append(item);
      }
    } else {
      channelFragment.append(el('p', 'channel-empty', '暂未找到公开联系方式。'));
    }
    els.drawerChannels.replaceChildren(channelFragment);

    els.drawer.hidden = false;
    els.scrim.hidden = false;
    requestAnimationFrame(() => els.drawerClose.focus());
  }

  function closeDrawer() {
    currentSite = null;
    els.drawer.hidden = true;
    els.scrim.hidden = true;
  }

  function filteredSites() {
    const query = state.query.trim().toLowerCase();
    return state.sites.filter((site) => {
      if (state.ops && site.operations !== state.ops) return false;
      if (state.contact && site.contact_status !== state.contact) return false;
      if (!query) return true;
      const haystack = [
        site.name, site.key, site.operations, site.contact_status, site.route,
        ...(site.models || []),
        ...(site.channels || []).flatMap((channel) => [channel.kind, channel.value]),
      ].join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }

  function renderRows() {
    const rows = state.filtered.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
    const fragment = document.createDocumentFragment();
    for (const site of rows) {
      const row = el('tr', 'company-row');
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', `查看 ${site.name} 的公开联系方式`);
      row.addEventListener('click', () => openDrawer(site));
      row.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openDrawer(site);
        }
      });

      const company = el('td', 'company-cell');
      company.append(
        el('span', 'company-name', site.name),
        el('span', 'company-domain', site.key)
      );
      if (site.models && site.models.length) {
        const modelLine = site.models.slice(0, 2).map(prettyModel).join(' · ');
        company.append(el('span', 'model-line', site.models.length > 2 ? `${modelLine} · +${site.models.length - 2}` : modelLine));
      }

      const ops = el('td', 'status-cell');
      ops.append(el('span', opsBadgeClass(site.operations), site.operations || '存续待核查'));

      const contact = el('td', 'contact-cell');
      contact.append(el('span', contactBadgeClass(site.contact_status), site.contact_status || '待核查'));
      contact.append(el('span', 'channel-summary', channelSummary(site.channels || [])));

      const route = el('td', 'route-cell', site.route || '—');
      const arrow = el('td', 'arrow-cell', '›');
      row.append(company, ops, contact, route, arrow);
      fragment.append(row);
    }
    els.companyRows.replaceChildren(fragment);
    els.emptyState.hidden = state.filtered.length !== 0;
  }

  function renderList() {
    state.filtered = filteredSites();
    const total = state.filtered.length;
    const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
    state.page = Math.max(0, Math.min(state.page, pageCount - 1));
    const start = total ? state.page * PAGE_SIZE + 1 : 0;
    const end = Math.min(total, (state.page + 1) * PAGE_SIZE);
    els.resultCount.textContent = total ? `匹配 ${numberFormatter.format(total)} 家` : '0 家';
    els.pageSummary.textContent = total ? `第 ${numberFormatter.format(start)}–${numberFormatter.format(end)} 家 · 共 ${numberFormatter.format(total)} 家` : '没有匹配结果';
    els.pageLabel.textContent = `${state.page + 1} / ${pageCount}`;
    els.prevPage.disabled = state.page === 0;
    els.nextPage.disabled = state.page >= pageCount - 1;
    renderRows();
  }

  function render(data) {
    state.sites = data.sites || [];
    state.filtered = state.sites;
    state.page = 0;
    state.query = '';
    state.ops = '';
    state.contact = '';
    els.dataDate.textContent = data.data_date || '—';
    els.searchInput.value = '';
    renderMetrics(data.summary || {});
    renderBars(data.summary || {});
    prepareFilters();
    renderList();
  }

  function bindEvents() {
    els.unlockForm.addEventListener('submit', unlock);
    els.accessCode.addEventListener('input', () => {
      if (!els.gateError.hidden) setGateError('');
    });
    els.lockButton.addEventListener('click', () => window.location.reload());
    els.searchInput.addEventListener('input', () => {
      state.query = els.searchInput.value;
      state.page = 0;
      renderList();
    });
    els.opsFilter.addEventListener('change', () => {
      state.ops = els.opsFilter.value;
      state.page = 0;
      renderList();
    });
    els.contactFilter.addEventListener('change', () => {
      state.contact = els.contactFilter.value;
      state.page = 0;
      renderList();
    });
    els.resetFilters.addEventListener('click', () => {
      state.query = '';
      state.ops = '';
      state.contact = '';
      els.searchInput.value = '';
      els.opsFilter.value = '';
      els.contactFilter.value = '';
      state.page = 0;
      renderList();
    });
    els.prevPage.addEventListener('click', () => {
      if (state.page > 0) {
        state.page -= 1;
        renderList();
      }
    });
    els.nextPage.addEventListener('click', () => {
      const pageCount = Math.max(1, Math.ceil(state.filtered.length / PAGE_SIZE));
      if (state.page < pageCount - 1) {
        state.page += 1;
        renderList();
      }
    });
    els.scrim.addEventListener('click', closeDrawer);
    els.drawerClose.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !els.drawer.hidden) closeDrawer();
    });
  }

  function init() {
    document.body.classList.add('locked');
    bindEvents();
  }

  init();
})();
