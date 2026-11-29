<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import MarkdownIt from 'markdown-it';
import { useSession } from './session';
import { createSseParser } from './sse';
import {
  PAGE_NAMES,
  MASTER_KINDS,
  DOC_KINDS,
  displayBusinessType,
  masterName,
  emptyDocSearch,
  emptyMasterBusiness,
  relevantMasterProperties,
  readErrorBody,
  createApiClient,
} from './api';
import MasterDialog from './components/MasterDialog.vue';
import RoleDialog from './components/RoleDialog.vue';
import DraftDialog from './components/DraftDialog.vue';

const session = useSession();

const md = new MarkdownIt({ html: false, linkify: false });
const defaultLinkOpen = md.renderer.rules.link_open || ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('rel', 'noopener noreferrer');
  tokens[idx].attrSet('target', '_blank');
  return defaultLinkOpen(tokens, idx, options, env, self);
};

const names = PAGE_NAMES;
const kinds = MASTER_KINDS;
const docKinds = DOC_KINDS;
const displayType = displayBusinessType;

const menus = ref([]);
const page = ref('dashboard');
const error = ref('');
const notice = ref('');
const loadingCount = ref(0);
const loading = computed(() => loadingCount.value > 0);
const username = ref('admin');
const password = ref('');

const hasPermission = key => session.user?.permissions?.includes(key) || false;
const canWrite = computed(() => hasPermission('masters.write'));
const canDocumentWrite = computed(() => hasPermission('documents.write'));
const canApprove = computed(() => hasPermission('documents.approve'));

const roleItems = ref([]);
const permissionCatalog = ref([]);
const roleEdit = ref(null);
const roleForm = ref({ code: '', name: '', active: true, permissions: [] });
const menuItems = ref([]);

const warehouses = ref([]);
const zones = ref([]);
const suppliers = ref([]);
const customers = ref([]);
const categories = ref([]);
const products = ref([]);
const locations = ref([]);

const docPage = ref(1);
const docTotal = ref(0);
const docSearch = ref(emptyDocSearch());
const docFilter = ref('');
const statusFilter = ref('');
const selectedDoc = ref(null);

const kind = ref('supplier');
const query = ref('');
const masterPage = ref(1);
const total = ref(0);
const rows = ref([]);
const events = ref([]);
const dashboard = ref({ trend: [], alerts: [] });
const days = ref(7);

const edit = ref(null);
const form = ref({ code: '', name: '', parentId: '', properties: '{}' });
const masterBusiness = ref(emptyMasterBusiness());

const draft = ref({ kind: 'INBOUND', businessType: 'PURCHASE', partnerId: '', warehouseId: '', note: '', lines: [] });
const showDraft = ref(false);
const draftId = ref(null);
let draftIdempotencyKey = '';

const conversations = ref([]);
const cid = ref('');
const messages = ref([]);
const steps = ref([]);
const question = ref('');
const streaming = ref(false);
const mode = ref('offline');
const confirmedDrafts = ref({});

const newUser = ref({ username: '', password: '', role: 'VIEWER' });

let controller = null;
let loadController = null;
let lastAttempt = null;
let workspaceEpoch = 0;
let loadEpoch = 0;
let booting = false;

const typeOptions = computed(() =>
  draft.value.kind === 'INBOUND'
    ? { PURCHASE: '采购入库', RETURN: '客户退货', OTHER: '其他入库' }
    : draft.value.kind === 'OUTBOUND'
      ? { SALE: '销售出库', TRANSFER: '调拨出库', SCRAP: '报废出库', OTHER: '其他出库' }
      : { OTHER: '其他' }
);
const partnerKind = computed(() =>
  draft.value.businessType === 'PURCHASE'
    ? 'supplier'
    : ['SALE', 'RETURN'].includes(draft.value.businessType)
      ? 'customer'
      : ''
);
const partnerOptions = computed(() =>
  partnerKind.value === 'supplier'
    ? suppliers.value
    : partnerKind.value === 'customer'
      ? customers.value
      : [...suppliers.value, ...customers.value]
);
const draftLocations = computed(() =>
  locations.value.filter(l => !draft.value.warehouseId || Number(l.warehouse_id) === Number(draft.value.warehouseId))
);
const proposals = computed(() => [
  ...new Map(steps.value.filter(s => s.type === 'draft_proposal').map(s => [s.proposal_id, s])).values(),
]);
const usage = computed(() => steps.value.filter(s => s.type === 'usage').at(-1));

function clearWorkspace() {
  workspaceEpoch++;
  loadEpoch++;
  controller?.abort();
  controller = null;
  loadController?.abort();
  loadController = null;
  streaming.value = false;
  lastAttempt = null;
  draftIdempotencyKey = '';
  confirmedDrafts.value = {};
  rows.value = [];
  events.value = [];
  selectedDoc.value = null;
  messages.value = [];
  steps.value = [];
  cid.value = '';
  conversations.value = [];
  menus.value = [];
  roleItems.value = [];
  permissionCatalog.value = [];
  menuItems.value = [];
  products.value = [];
  locations.value = [];
  warehouses.value = [];
  zones.value = [];
  suppliers.value = [];
  customers.value = [];
  categories.value = [];
  query.value = '';
  masterPage.value = 1;
  total.value = 0;
  docPage.value = 1;
  docTotal.value = 0;
  docFilter.value = '';
  statusFilter.value = '';
  docSearch.value = emptyDocSearch();
  edit.value = null;
  form.value = { code: '', name: '', parentId: '', properties: '{}' };
  masterBusiness.value = emptyMasterBusiness();
  roleEdit.value = null;
  roleForm.value = { code: '', name: '', active: true, permissions: [] };
  showDraft.value = false;
  draftId.value = null;
  draft.value = { kind: 'INBOUND', businessType: 'PURCHASE', partnerId: '', warehouseId: '', note: '', lines: [] };
  newUser.value = { username: '', password: '', role: 'VIEWER' };
  question.value = '';
  dashboard.value = { trend: [], alerts: [] };
  error.value = '';
  notice.value = '';
}

const { request, allMasters } = createApiClient({
  getToken: () => session.token,
  onUnauthorized: () => {
    session.clear();
    clearWorkspace();
  },
});

async function safely(fn) {
  error.value = '';
  notice.value = '';
  loadingCount.value++;
  try {
    return await fn();
  } catch (e) {
    if (e?.name !== 'AbortError') {
      error.value = e.message;
    }
  } finally {
    loadingCount.value = Math.max(0, loadingCount.value - 1);
  }
}

async function login() {
  clearWorkspace();
  await safely(async () => {
    const value = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: username.value, password: password.value }),
    });
    session.login(value);
    password.value = '';
    await boot();
  });
}

async function boot() {
  booting = true;
  try {
    session.user = await request('/api/auth/me');
    menus.value = await request('/api/auth/menus');
    if (!menus.value.some(m => m.id === page.value)) {
      page.value = menus.value[0]?.id || '';
    }
  } finally {
    booting = false;
  }
  await load();
}

async function loadLookups(signal) {
  if (!hasPermission('masters.read')) return;
  const myWorkspace = workspaceEpoch;
  const [prod, loc, wh, sup, cus, cat, zn] = await Promise.all([
    allMasters('product', signal),
    allMasters('location', signal),
    allMasters('warehouse', signal),
    allMasters('supplier', signal),
    allMasters('customer', signal),
    allMasters('category', signal),
    allMasters('zone', signal),
  ]);
  if (myWorkspace !== workspaceEpoch) return;
  for (const l of loc) {
    l.warehouse_id = zn.find(z => z.id === l.parent_id)?.parent_id;
  }
  products.value = prod;
  locations.value = loc;
  warehouses.value = wh;
  suppliers.value = sup;
  customers.value = cus;
  categories.value = cat;
  zones.value = zn;
}

async function logout() {
  controller?.abort();
  await safely(async () => {
    await request('/api/auth/logout', { method: 'POST' });
  });
  session.clear();
  clearWorkspace();
}

async function load() {
  if (!session.token) return;
  loadController?.abort();
  const activeLoadController = new AbortController();
  loadController = activeLoadController;
  const signal = activeLoadController.signal;
  const myEpoch = ++loadEpoch;
  const myWorkspace = workspaceEpoch;
  const targetPage = page.value;
  const isCurrent = () => myEpoch === loadEpoch && myWorkspace === workspaceEpoch && page.value === targetPage;

  if (targetPage === 'dashboard') {
    const data = await request(`/api/dashboard?days=${days.value}`, { signal });
    if (isCurrent()) dashboard.value = data;
  } else if (targetPage === 'masters') {
    const data = await request(
      `/api/masters/${kind.value}?q=${encodeURIComponent(query.value)}&page=${masterPage.value}&size=20`,
      { signal }
    );
    if (!isCurrent()) return;
    rows.value = data.items;
    total.value = data.total;
    await loadLookups(signal);
  } else if (targetPage === 'inventory') {
    const [inv, ev] = await Promise.all([
      request(`/api/inventory?q=${encodeURIComponent(query.value)}`, { signal }),
      request('/api/events', { signal }),
    ]);
    if (!isCurrent()) return;
    rows.value = inv;
    events.value = ev;
  } else if (targetPage === 'documents') {
    const params = new URLSearchParams({
      kind: docFilter.value,
      status: statusFilter.value,
      page: String(docPage.value),
      size: '20',
    });
    for (const [k, v] of Object.entries(docSearch.value)) {
      if (v !== '' && v !== null) params.set(k, v);
    }
    const data = await request('/api/documents/search?' + params, { signal });
    if (!isCurrent()) return;
    rows.value = data.items;
    docTotal.value = data.total;
    await loadLookups(signal);
  } else if (targetPage === 'alerts') {
    const data = await request('/api/alerts', { signal });
    if (isCurrent()) rows.value = data;
  } else if (targetPage === 'users') {
    const [users, roles] = await Promise.all([
      request('/api/users', { signal }),
      request('/api/role-options', { signal }),
    ]);
    if (!isCurrent()) return;
    rows.value = users;
    roleItems.value = roles;
    if (!roleItems.value.some(r => r.code === newUser.value.role)) {
      newUser.value.role = roleItems.value[0]?.code || '';
    }
  } else if (targetPage === 'roles') {
    const data = await request('/api/roles', { signal });
    if (!isCurrent()) return;
    roleItems.value = data.items;
    permissionCatalog.value = data.catalog;
  } else if (targetPage === 'menus') {
    const data = await request('/api/menus', { signal });
    if (!isCurrent()) return;
    menuItems.value = data.items;
    permissionCatalog.value = data.catalog;
  } else if (targetPage === 'agent') {
    const [convs, health] = await Promise.all([
      request('/agent/conversations', { signal }),
      request('/agent/health', { signal }),
    ]);
    if (!isCurrent()) return;
    conversations.value = convs;
    mode.value = health.mode;
    await loadLookups(signal);
  }
}

function newMaster(row) {
  edit.value = row?.id || 0;
  let props = {};
  if (row?.properties) {
    try {
      props = JSON.parse(row.properties);
    } catch {
      props = {};
    }
  }
  form.value = row
    ? { code: row.code, name: row.name, parentId: row.parent_id ?? '', properties: row.properties }
    : { code: '', name: '', parentId: '', properties: '{}' };
  masterBusiness.value = emptyMasterBusiness(props);
}

async function saveMaster() {
  await safely(async () => {
    let baseProperties;
    try {
      baseProperties = JSON.parse(form.value.properties || '{}');
      if (!baseProperties || typeof baseProperties !== 'object' || Array.isArray(baseProperties)) {
        throw Error('扩展属性必须是 JSON 对象');
      }
    } catch (e) {
      throw Error(e.message === '扩展属性必须是 JSON 对象' ? e.message : '扩展属性不是有效的 JSON');
    }
    const properties = relevantMasterProperties(kind.value, baseProperties, masterBusiness.value);
    const body = {
      ...form.value,
      parentId: form.value.parentId === '' || form.value.parentId === null ? null : Number(form.value.parentId),
      properties,
    };
    await request(`/api/masters/${kind.value}${edit.value ? '/' + edit.value : ''}`, {
      method: edit.value ? 'PUT' : 'POST',
      body: JSON.stringify(body),
    });
    edit.value = null;
    await load();
    notice.value = '已保存';
  });
}

async function removeMaster(id) {
  if (!confirm('删除这条基础资料？已有引用的资料会被后端拒绝删除。')) return;
  await safely(async () => {
    await request(`/api/master/${id}`, { method: 'DELETE' });
    await load();
  });
}

async function exportXlsx() {
  await safely(async () => {
    const requestToken = session.token;
    const response = await fetch(`/api/masters/${kind.value}/export`, {
      headers: { Authorization: `Bearer ${requestToken}` },
    });
    if (requestToken !== session.token) {
      throw Error('登录状态已变更，旧请求已丢弃');
    }
    if (!response.ok) {
      const body = await readErrorBody(response);
      if (response.status === 401) {
        session.clear();
        clearWorkspace();
      }
      throw Error(body.message || body.detail || '导出失败');
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = `${kind.value}.xlsx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}

async function importXlsx(e) {
  const file = e.target.files[0];
  if (!file) return;
  await safely(async () => {
    const data = new FormData();
    data.append('file', file);
    const value = await request(`/api/masters/${kind.value}/import`, { method: 'POST', body: data });
    notice.value = `导入 ${value.imported} 行`;
    await load();
  });
  e.target.value = '';
}

function addLine() {
  draft.value.lines.push({
    productId: products.value[0]?.id ?? '',
    locationId: draftLocations.value[0]?.id ?? '',
    targetLocationId: '',
    batch: '',
    quantity: 1,
    unitPrice: 0,
    productionDate: '',
    expiryDate: '',
  });
}

function openDraft() {
  draftId.value = null;
  draftIdempotencyKey = crypto.randomUUID();
  draft.value = {
    kind: 'INBOUND',
    businessType: 'PURCHASE',
    partnerId: '',
    warehouseId: warehouses.value[0]?.id ?? '',
    note: '',
    lines: [],
  };
  addLine();
  showDraft.value = true;
}

async function editDraft(id) {
  await safely(async () => {
    const d = await request(`/api/documents/${id}`);
    draftId.value = id;
    draftIdempotencyKey = '';
    draft.value = {
      kind: d.kind,
      note: d.note,
      businessType: d.business_type,
      partnerId: d.partner_id ?? '',
      warehouseId: d.warehouse_id ?? '',
      lines: d.lines.map(l => ({
        productId: l.product_id ?? '',
        locationId: l.location_id ?? '',
        targetLocationId: l.target_location_id ?? '',
        batch: l.batch,
        quantity: l.quantity,
        unitPrice: l.unit_price,
        productionDate: l.production_date || '',
        expiryDate: l.expiry_date || '',
      })),
    };
    showDraft.value = true;
  });
}

async function deleteDraft(id) {
  if (!confirm('删除这张尚未生效的草稿？')) return;
  await safely(async () => {
    await request(`/api/documents/${id}`, { method: 'DELETE' });
    if (selectedDoc.value?.id === id) selectedDoc.value = null;
    await load();
  });
}

async function saveDraft() {
  await safely(async () => {
    const isMove = draft.value.kind === 'MOVE';
    const body = {
      ...draft.value,
      warehouseId: draft.value.warehouseId === '' ? null : Number(draft.value.warehouseId),
      partnerId: draft.value.partnerId === '' || draft.value.partnerId === null ? null : Number(draft.value.partnerId),
      lines: draft.value.lines.map(l => ({
        ...l,
        productId: Number(l.productId),
        locationId: Number(l.locationId),
        targetLocationId: isMove && l.targetLocationId !== '' && l.targetLocationId !== null ? Number(l.targetLocationId) : null,
        productionDate: l.productionDate || null,
        expiryDate: l.expiryDate || null,
      })),
    };
    const headers = !draftId.value && draftIdempotencyKey ? { 'Idempotency-Key': draftIdempotencyKey } : {};
    await request('/api/documents' + (draftId.value ? '/' + draftId.value : ''), {
      method: draftId.value ? 'PUT' : 'POST',
      headers,
      body: JSON.stringify(body),
    });
    draftIdempotencyKey = '';
    showDraft.value = false;
    await load();
    notice.value = '草稿已保存，库存未变更';
  });
}

async function action(id, verb) {
  await safely(async () => {
    await request(`/api/documents/${id}/${verb}`, { method: 'POST' });
    await load();
    selectedDoc.value = await request(`/api/documents/${id}`);
  });
}

async function inspect(id) {
  await safely(async () => {
    selectedDoc.value = await request(`/api/documents/${id}`);
  });
}

function printDoc() {
  window.print();
}

async function confirmDraft(proposal) {
  await safely(async () => {
    const d = await request(`/agent/conversations/${cid.value}/drafts/${proposal.proposal_id}/confirm`, {
      method: 'POST',
    });
    confirmedDrafts.value = { ...confirmedDrafts.value, [proposal.proposal_id]: d.id };
    notice.value = `已创建草稿 #${d.id}，库存未改变，请到业务单据页人工审核`;
  });
}

async function openConversation(id) {
  if (streaming.value) return;
  await safely(async () => {
    const d = await request(`/agent/conversations/${id}`);
    cid.value = id;
    messages.value = d.messages;
    steps.value = d.events;
    confirmedDrafts.value = { ...(d.confirmed_drafts || {}) };
  });
}

async function createConversationOnly(signal) {
  const created = await request('/agent/conversations', {
    method: 'POST',
    signal,
    body: JSON.stringify({ title: question.value.slice(0, 80) || '新会话' }),
  });
  cid.value = created.id;
  messages.value = [];
  steps.value = [];
  confirmedDrafts.value = {};
  conversations.value = [created, ...conversations.value.filter(c => c.id !== created.id)];
  return created;
}

async function newConversation() {
  if (streaming.value) return;
  await safely(async () => {
    await createConversationOnly();
  });
}

async function send() {
  if (!question.value.trim() || streaming.value) return;
  const token = session.token;
  const epoch = workspaceEpoch;
  const content = question.value.trim();
  const activeController = new AbortController();
  const current = () => session.token === token && workspaceEpoch === epoch;
  streaming.value = true;
  error.value = '';
  controller = activeController;
  let pushedOptimistic = false;
  let receivedAssistantContent = false;
  try {
    if (!cid.value) {
      await createConversationOnly(activeController.signal);
    }
    if (!current() || !cid.value) return;
    const conversation = cid.value;
    question.value = '';
    messages.value.push({ role: 'user', content }, { role: 'assistant', content: '' });
    pushedOptimistic = true;
    const answer = messages.value.at(-1);
    if (!lastAttempt || lastAttempt.cid !== conversation || lastAttempt.content !== content) {
      lastAttempt = { cid: conversation, content, id: crypto.randomUUID() };
    }
    const response = await fetch(`/agent/conversations/${conversation}/chat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, request_id: lastAttempt.id }),
      signal: activeController.signal,
    });
    if (!current()) return;
    if (!response.ok) {
      const body = await readErrorBody(response);
      if (response.status === 401) {
        session.clear();
        clearWorkspace();
      }
      throw Error(body.detail || body.message || `Agent请求失败 ${response.status}`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parse = createSseParser(event => {
      if (!current()) return;
      if (event.type === 'answer_delta') {
        receivedAssistantContent = true;
        answer.content += event.text;
      } else if (event.type === 'error') {
        throw Error(event.message);
      } else {
        if (event.type === 'done') lastAttempt = null;
        steps.value.push(event);
      }
    });
    while (true) {
      const { done, value } = await reader.read();
      if (!current()) {
        await reader.cancel();
        break;
      }
      if (done) {
        parse(decoder.decode(), true);
        break;
      }
      parse(decoder.decode(value, { stream: true }));
    }
  } catch (e) {
    if (current()) {
      if (pushedOptimistic && !receivedAssistantContent) {
        messages.value.splice(-2, 2);
        if (e.name !== 'AbortError') {
          question.value = content;
        }
      }
      if (e.name !== 'AbortError') {
        error.value = e.message;
      } else {
        notice.value = '已中断生成；已发生的工具操作请到业务单据页核对';
      }
    }
  } finally {
    if (controller === activeController) {
      streaming.value = false;
      controller = null;
    }
  }
}

function newRole(row) {
  roleEdit.value = row?.code || '';
  roleForm.value = row
    ? { code: row.code, name: row.name, active: row.active, permissions: [...row.permissions] }
    : { code: '', name: '', active: true, permissions: [] };
}

async function saveRole() {
  await safely(async () => {
    await request('/api/roles' + (roleEdit.value ? '/' + roleEdit.value : ''), {
      method: roleEdit.value ? 'PUT' : 'POST',
      body: JSON.stringify(roleForm.value),
    });
    roleEdit.value = null;
    await boot();
    notice.value = '角色权限已更新，已有Token按新权限校验';
  });
}

async function deleteRole(code) {
  if (!confirm('删除未被用户引用的自定义角色？')) return;
  await safely(async () => {
    await request('/api/roles/' + code, { method: 'DELETE' });
    await load();
  });
}

async function saveMenu(menu) {
  await safely(async () => {
    await request('/api/menus/' + menu.id, {
      method: 'PUT',
      body: JSON.stringify({
        label: menu.label,
        permissionKey: menu.permission_key,
        sortOrder: menu.sort_order,
        active: menu.active,
      }),
    });
    await boot();
    notice.value = '菜单已保存';
  });
}

async function assignRole(u, role) {
  await safely(async () => {
    await request(`/api/users/${u.id}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
    await boot();
    notice.value = '用户角色已更新';
  });
}

function searchDocs() {
  docPage.value = 1;
  safely(load);
}

function resetDocs() {
  docFilter.value = '';
  statusFilter.value = '';
  docSearch.value = emptyDocSearch();
  searchDocs();
}

async function addUser() {
  await safely(async () => {
    await request('/api/users', { method: 'POST', body: JSON.stringify(newUser.value) });
    newUser.value = { username: '', password: '', role: roleItems.value[0]?.code || 'VIEWER' };
    await load();
  });
}

watch(
  () => draft.value.kind,
  () => {
    if (showDraft.value && !Object.hasOwn(typeOptions.value, draft.value.businessType)) {
      draft.value.businessType = Object.keys(typeOptions.value)[0];
      draft.value.partnerId = '';
    }
  }
);

watch(
  () => draft.value.businessType,
  () => {
    if (showDraft.value && !partnerOptions.value.some(p => Number(p.id) === Number(draft.value.partnerId))) {
      draft.value.partnerId = '';
    }
  }
);

watch(
  () => draft.value.warehouseId,
  () => {
    if (showDraft.value) {
      for (const l of draft.value.lines) {
        if (!draftLocations.value.some(x => Number(x.id) === Number(l.locationId))) {
          l.locationId = '';
        }
      }
    }
  }
);

watch([page, kind, days], () => {
  if (booting) return;
  rows.value = [];
  events.value = [];
  query.value = '';
  masterPage.value = 1;
  docPage.value = 1;
  selectedDoc.value = null;
  safely(load);
});

onMounted(() => {
  if (session.token) safely(boot);
});

const trendPoints = computed(() => {
  const t = dashboard.value.trend || [];
  const max = Math.max(1, ...t.flatMap(x => [Number(x.inbound), Number(x.outbound)]));
  return ['inbound', 'outbound'].map(key =>
    t
      .map((x, i) => `${t.length === 1 ? 350 : 30 + (i * 640) / (t.length - 1)},${170 - (Number(x[key]) * 140) / max}`)
      .join(' ')
  );
});
</script>

<template>
  <main v-if="!session.token" class="login">
    <div class="brand">W / 仓储工作台</div>
    <h1>让每一件库存有据可查</h1>
    <p>库存可追溯 · 业务审核 · 多 Agent 协同</p>
    <form @submit.prevent="login">
      <label>用户名<input v-model="username" autocomplete="username" required></label>
      <label>密码<input v-model="password" type="password" autocomplete="current-password" required></label>
      <button :disabled="loading">登录工作台</button>
    </form>
    <p role="alert" class="error">{{ error }}</p>
  </main>

  <div v-else class="shell">
    <aside>
      <div class="brand">W / 仓储工作台</div>
      <small>OPERATIONS &amp; AGENTS</small>
      <nav>
        <button v-for="m in menus" :key="m.id" :class="{ active: page === m.id }" @click="page = m.id">
          {{ m.label || names[m.id] }}
        </button>
      </nav>
      <div class="identity">
        {{ session.user?.username }} · {{ session.user?.role }}
        <button class="quiet" @click="logout">退出登录</button>
      </div>
    </aside>

    <main class="workspace">
      <header>
        <div>
          <small>WAREHOUSE / {{ page.toUpperCase() }}</small>
          <h1>{{ menus.find(m => m.id === page)?.label || names[page] }}</h1>
        </div>
        <span class="badge">WMS · 仓储协同</span>
      </header>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <p v-if="notice" role="status" class="notice">{{ notice }}</p>

      <section v-if="page === 'dashboard'">
        <div class="toolbar">
          <p>库存、待办与预警概况</p>
          <select v-model="days">
            <option :value="7">近7天</option>
            <option :value="30">近30天</option>
          </select>
          <button class="quiet" @click="safely(load)">刷新</button>
        </div>
        <div class="metrics">
          <article><small>库存批次 / 库位</small><strong>{{ dashboard.inventoryRows || 0 }}</strong></article>
          <article><small>待审核单据</small><strong>{{ dashboard.pending || 0 }}</strong></article>
          <article><small>当前预警</small><strong>{{ dashboard.alerts?.length || 0 }}</strong></article>
        </div>
        <article class="panel">
          <h2>库存变动趋势</h2>
          <p class="muted">正向 / 负向库存流水，包含调整与移库；不等同于采购 / 销售统计。</p>
          <svg v-if="dashboard.trend?.length" viewBox="0 0 700 200" role="img" aria-label="每日正向和负向库存流水趋势">
            <path d="M30 20V170H680" fill="none" stroke="#cad5df" />
            <g v-for="(points, series) in trendPoints" :key="series">
              <polyline :points="points" fill="none" :stroke="series === 0 ? '#087d79' : '#d1863d'" stroke-width="3" />
              <circle
                v-for="(point, i) in points.split(' ')"
                :key="i"
                :cx="point.split(',')[0]"
                :cy="point.split(',')[1]"
                r="4"
                :fill="series === 0 ? '#087d79' : '#d1863d'"
              />
            </g>
          </svg>
          <p v-else class="empty">审核首张单据后，这里会出现库存流水。</p>
          <div class="scroll">
            <table>
              <thead>
                <tr><th>日期</th><th>正向变动</th><th>负向变动</th></tr>
              </thead>
              <tbody>
                <tr v-for="d in dashboard.trend" :key="d.day">
                  <td>{{ d.day }}</td>
                  <td>{{ d.inbound }}</td>
                  <td>{{ d.outbound }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>
      </section>

      <section v-if="page === 'masters'">
        <div class="toolbar">
          <select v-model="kind">
            <option v-for="(n, k) in kinds" :key="k" :value="k">{{ n }}</option>
          </select>
          <input v-model="query" placeholder="搜索名称或编码" @keyup.enter="safely(load)">
          <button class="quiet" @click="safely(load)">搜索</button>
          <button v-if="canWrite" @click="newMaster()">新增{{ kinds[kind] }}</button>
          <button class="quiet" @click="exportXlsx">导出 Excel</button>
          <label v-if="canWrite" class="file">导入 Excel<input type="file" accept=".xlsx,.xls" @change="importXlsx"></label>
        </div>
        <div class="panel scroll">
          <table>
            <thead>
              <tr><th>ID / 编码</th><th>名称</th><th>父级ID</th><th>属性</th><th>操作</th></tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.id">
                <td><small>#{{ r.id }}</small><br>{{ r.code }}</td>
                <td>{{ r.name }}</td>
                <td>{{ r.parent_id || '—' }}</td>
                <td class="wrap">{{ r.properties }}</td>
                <td>
                  <template v-if="canWrite">
                    <button class="quiet" @click="newMaster(r)">编辑</button>
                    <button class="quiet danger" @click="removeMaster(r.id)">删除</button>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="!rows.length" class="empty">暂无资料，先建立仓库 → 库区 → 库位，再建立商品。</p>
        </div>
        <div class="toolbar">
          <button class="quiet" :disabled="masterPage <= 1" @click="masterPage--; safely(load)">上一页</button>
          <span>{{ masterPage }} 页 / {{ total }} 条</span>
          <button class="quiet" :disabled="masterPage * 20 >= total" @click="masterPage++; safely(load)">下一页</button>
        </div>
      </section>

      <section v-if="page === 'inventory'">
        <div class="toolbar">
          <input v-model="query" placeholder="商品 / 仓库 / 库位" @keyup.enter="safely(load)">
          <button class="quiet" @click="safely(load)">查询</button>
        </div>
        <div class="panel scroll">
          <table>
            <thead>
              <tr><th>商品</th><th>仓库 / 库区 / 库位</th><th>批次</th><th>在库</th><th>冻结</th><th>可用</th></tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.id">
                <td>{{ r.product_name }}</td>
                <td>{{ r.warehouse_name }} / {{ r.zone_name }} / {{ r.location_name }}</td>
                <td>{{ r.batch || '—' }}</td>
                <td>{{ r.quantity }}</td>
                <td>{{ r.frozen }}</td>
                <td><b>{{ r.available }}</b></td>
              </tr>
            </tbody>
          </table>
          <p v-if="!rows.length" class="empty">暂无库存。创建并审核入库单后生成库存。</p>
        </div>
        <h2>最近库存流水</h2>
        <div class="panel scroll">
          <table>
            <thead>
              <tr><th>时间</th><th>单据ID</th><th>商品ID / 库位ID</th><th>数量变化</th><th>冻结变化</th><th>余额</th></tr>
            </thead>
            <tbody>
              <tr v-for="e in events" :key="e.id">
                <td>{{ e.created_at }}</td>
                <td>{{ e.document_id }}</td>
                <td>{{ e.product_id }} / {{ e.location_id }}</td>
                <td>{{ e.quantity_delta }}</td>
                <td>{{ e.frozen_delta }}</td>
                <td>{{ e.balance }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="page === 'documents'">
        <form class="toolbar filters" @submit.prevent="searchDocs">
          <label>
            单据类型
            <select v-model="docFilter">
              <option value="">全部</option>
              <option v-for="(n, k) in docKinds" :key="k" :value="k">{{ n }}</option>
            </select>
          </label>
          <label>
            状态
            <select v-model="statusFilter">
              <option value="">全部</option>
              <option>DRAFT</option>
              <option>SUBMITTED</option>
              <option>APPROVED</option>
              <option>REJECTED</option>
              <option>CANCELLED</option>
            </select>
          </label>
          <label>单号<input v-model="docSearch.q" placeholder="单号关键词"></label>
          <label>
            业务类型
            <select v-model="docSearch.businessType">
              <option value="">全部</option>
              <option v-for="k in ['PURCHASE', 'RETURN', 'SALE', 'TRANSFER', 'SCRAP', 'OTHER']" :key="k" :value="k">
                {{ displayType(k) }}
              </option>
            </select>
          </label>
          <label>
            仓库
            <select v-model="docSearch.warehouseId">
              <option value="">全部</option>
              <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
            </select>
          </label>
          <label>
            供应商 / 客户
            <select v-model="docSearch.partnerId">
              <option value="">全部</option>
              <option v-for="p in [...suppliers, ...customers]" :key="p.id" :value="p.id">
                {{ p.name }} · {{ kinds[p.kind] }}
              </option>
            </select>
          </label>
          <label>创建日期从<input v-model="docSearch.from" type="date"></label>
          <label>至<input v-model="docSearch.to" type="date"></label>
          <button>筛选</button>
          <button type="button" class="quiet" @click="resetDocs">重置</button>
          <button v-if="canDocumentWrite" type="button" @click="openDraft">新建草稿</button>
        </form>
        <div class="panel scroll">
          <table>
            <thead>
              <tr><th>单号</th><th>类型 / 业务</th><th>仓库 / 往来单位</th><th>状态</th><th>创建时间</th><th>操作</th></tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.id">
                <td class="wrap">{{ r.number }}</td>
                <td>{{ docKinds[r.kind] }}<br><small>{{ displayType(r.business_type) }}</small></td>
                <td>{{ r.warehouse_name || '历史未分配' }}<br><small>{{ r.partner_name || '—' }}</small></td>
                <td><span class="badge">{{ r.status }}</span></td>
                <td>{{ r.created_at }}</td>
                <td>
                  <button class="quiet" @click="inspect(r.id)">详情</button>
                  <template v-if="r.status === 'DRAFT' && canDocumentWrite">
                    <button class="quiet" @click="editDraft(r.id)">编辑</button>
                    <button class="quiet danger" @click="deleteDraft(r.id)">删除</button>
                    <button class="quiet" @click="action(r.id, 'submit')">提交</button>
                  </template>
                  <button v-if="['DRAFT', 'SUBMITTED'].includes(r.status) && canDocumentWrite" class="quiet" @click="action(r.id, 'cancel')">取消</button>
                  <template v-if="r.status === 'SUBMITTED' && canApprove">
                    <button class="quiet" @click="action(r.id, 'approve')">审核通过</button>
                    <button class="quiet danger" @click="action(r.id, 'reject')">驳回</button>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="!rows.length" class="empty">暂无单据。草稿与提交操作均不会变更库存。</p>
        </div>
        <div class="toolbar">
          <button class="quiet" :disabled="docPage <= 1" @click="docPage--; safely(load)">上一页</button>
          <span>{{ docPage }} 页 / {{ docTotal }} 张</span>
          <button class="quiet" :disabled="docPage * 20 >= docTotal" @click="docPage++; safely(load)">下一页</button>
        </div>
        <article v-if="selectedDoc" class="panel printable">
          <div class="toolbar">
            <h2>单据 #{{ selectedDoc.id }}</h2>
            <button class="quiet" @click="printDoc">打印</button>
          </div>
          <p>{{ docKinds[selectedDoc.kind] }} · {{ selectedDoc.status }} · {{ selectedDoc.number }}</p>
          <p>{{ selectedDoc.warehouse_name }} · {{ selectedDoc.partner_name || '无往来单位' }} · {{ displayType(selectedDoc.business_type) }}</p>
          <p>{{ selectedDoc.note }}</p>
          <div class="scroll">
            <table>
              <thead>
                <tr><th>商品ID</th><th>库位ID</th><th>目标库位ID</th><th>批次</th><th>数量</th><th>单价</th></tr>
              </thead>
              <tbody>
                <tr v-for="l in selectedDoc.lines" :key="l.id">
                  <td>{{ l.product_id }}</td>
                  <td>{{ l.location_id }}</td>
                  <td>{{ l.target_location_id || '—' }}</td>
                  <td>{{ l.batch }}</td>
                  <td>{{ l.quantity }}</td>
                  <td>{{ l.unit_price }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>
      </section>

      <section v-if="page === 'alerts'">
        <div class="toolbar">
          <p>安全库存与批次效期预警</p>
          <button class="quiet" @click="safely(load)">刷新</button>
        </div>
        <div class="panel scroll">
          <table>
            <thead>
              <tr><th>类型</th><th>商品</th><th>可用量</th><th>缺口 / 超额</th><th>失效日期</th></tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in rows" :key="i">
                <td>{{ r.type }}</td>
                <td>{{ r.product }}</td>
                <td>{{ r.available }}</td>
                <td>{{ r.gap ?? '—' }}</td>
                <td>{{ r.expiryDate || '—' }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="!rows.length" class="empty">当前无预警。</p>
        </div>
      </section>

      <section v-if="page === 'users'">
        <form class="toolbar" @submit.prevent="addUser">
          <input v-model="newUser.username" placeholder="新用户名" required>
          <input v-model="newUser.password" type="password" minlength="12" placeholder="至少12位密码" autocomplete="new-password" required>
          <select v-model="newUser.role" required>
            <option v-for="r in roleItems" :key="r.code" :value="r.code">{{ r.name }} · {{ r.code }}</option>
          </select>
          <button>创建用户</button>
        </form>
        <div class="panel">
          <table>
            <thead>
              <tr><th>ID</th><th>用户</th><th>当前角色</th></tr>
            </thead>
            <tbody>
              <tr v-for="u in rows" :key="u.id">
                <td>{{ u.id }}</td>
                <td>{{ u.username }}</td>
                <td>
                  <select :aria-label="u.username + '的角色'" :value="u.role" @change="assignRole(u, $event.target.value)">
                    <option v-for="r in roleItems" :key="r.code" :value="r.code">{{ r.name }} · {{ r.code }}</option>
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="page === 'roles'">
        <div class="toolbar">
          <p>权限变更即时作用于已有登录会话。</p>
          <button @click="newRole()">新增角色</button>
        </div>
        <div class="panel scroll">
          <table>
            <thead>
              <tr><th>代码</th><th>角色名称</th><th>状态</th><th>权限</th><th>操作</th></tr>
            </thead>
            <tbody>
              <tr v-for="r in roleItems" :key="r.code">
                <td>{{ r.code }}</td>
                <td>{{ r.name }}</td>
                <td>{{ r.active ? '启用' : '停用' }}</td>
                <td class="wrap">{{ r.permissions.join(' / ') }}</td>
                <td>
                  <button v-if="r.code !== 'ADMIN'" class="quiet" @click="newRole(r)">编辑</button>
                  <button v-if="!['ADMIN', 'OPERATOR', 'VIEWER', 'AUDITOR'].includes(r.code)" class="quiet danger" @click="deleteRole(r.code)">删除</button>
                  <small v-if="r.code === 'ADMIN'">受保护</small>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="page === 'menus'">
        <p class="muted">配置现有功能入口的名称、顺序、显示权限和启用状态；修改菜单不授予后端操作权限。</p>
        <div class="panel scroll">
          <table>
            <thead>
              <tr><th>功能ID</th><th>显示名称</th><th>显示权限</th><th>排序</th><th>启用</th><th></th></tr>
            </thead>
            <tbody>
              <tr v-for="m in menuItems" :key="m.id">
                <td>{{ m.id }}</td>
                <td><input v-model="m.label" :aria-label="m.id + '菜单名称'" maxlength="100"></td>
                <td>
                  <select v-model="m.permission_key" :disabled="['users', 'roles', 'menus'].includes(m.id)" :aria-label="m.id + '显示权限'">
                    <option v-for="p in permissionCatalog" :key="p">{{ p }}</option>
                  </select>
                </td>
                <td><input v-model.number="m.sort_order" type="number" style="width:90px" :aria-label="m.id + '排序'"></td>
                <td><input v-model="m.active" type="checkbox" :disabled="m.id === 'menus'" :aria-label="m.id + '启用'"></td>
                <td><button class="quiet" @click="saveMenu(m)">保存</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="page === 'agent'" class="chat-layout">
        <div class="conversation-list">
          <button :disabled="streaming" @click="newConversation">＋ 新会话</button>
          <button v-for="c in conversations" :key="c.id" class="quiet" :disabled="streaming" @click="openConversation(c.id)">
            {{ c.title }}
          </button>
        </div>
        <div class="panel chat">
          <p class="muted">
            主管 / 库存 / 单据 / 预警 / 统计 · {{ mode === 'offline' ? '离线接口联调，不调用大模型' : '在线模型模式' }}
          </p>
          <details>
            <summary>执行时间线（{{ steps.length }}）</summary>
            <ol>
              <li v-for="(s, i) in steps" :key="i">
                {{ s.type }} {{ s.expert || s.tool || s.message || '' }}
                <span v-if="s.elapsed_ms">{{ s.elapsed_ms }}ms</span>
              </li>
            </ol>
          </details>
          <p v-if="usage" class="muted" data-testid="usage">
            本次：{{ usage.route }} · 模型 {{ usage.model_calls }} 次 · 工具 {{ usage.tool_calls }} 次 ·
            输入 {{ usage.input_tokens ?? '未知' }} / 输出 {{ usage.output_tokens ?? '未知' }} tokens ·
            {{ usage.elapsed_ms }}ms · 费用 {{ usage.estimated_cost ?? '未配置或未报告' }} {{ usage.currency }}
          </p>
          <section v-for="p in proposals" :key="p.proposal_id" class="panel" data-testid="draft-proposal">
            <h3>待确认的草稿方案</h3>
            <p>
              仓库：{{ masterName(warehouses, p.draft?.warehouseId) }}；
              类型：{{ docKinds[p.draft?.kind] }} / {{ displayType(p.draft?.businessType) }}
            </p>
            <p v-for="(line, i) in (p.draft?.lines || [])" :key="i">
              {{ masterName(products, line?.productId) }} · {{ masterName(locations, line?.locationId) }} ·
              数量 {{ line?.quantity }} · 批次 {{ line?.batch || '无' }}
            </p>
            <details>
              <summary>核对完整方案</summary>
              <pre>{{ JSON.stringify(p.draft, null, 2) }}</pre>
            </details>
            <button
              v-if="canDocumentWrite"
              :disabled="loading || streaming || !!confirmedDrafts[p.proposal_id]"
              @click="confirmDraft(p)"
            >
              {{ confirmedDrafts[p.proposal_id] ? '已创建草稿 #' + confirmedDrafts[p.proposal_id] : '确认创建草稿' }}
            </button>
            <p>确认只创建草稿，库存须人工审核后才改变。</p>
          </section>
          <div v-if="!messages.length" class="empty">可以先问：“当前库存有哪些？”或“有哪些库存预警？”</div>
          <article v-for="(m, i) in messages" :key="i" :class="['message', m.role]">
            <small>{{ m.role === 'user' ? '你' : '仓储助手' }}</small>
            <div class="markdown" v-html="md.render(m.content)"></div>
          </article>
          <form class="chat-input" @submit.prevent="send">
            <textarea v-model="question" rows="3" placeholder="输入问题；草稿须人工审核后生效" :disabled="streaming"></textarea>
            <button v-if="!streaming" :disabled="!question.trim()">发送</button>
            <button v-else type="button" @click="controller?.abort()">停止</button>
          </form>
        </div>
      </section>
    </main>

    <MasterDialog
      v-if="edit !== null"
      :edit="edit"
      :kind="kind"
      :kinds="kinds"
      :form="form"
      :master-business="masterBusiness"
      :warehouses="warehouses"
      :zones="zones"
      :categories="categories"
      :suppliers="suppliers"
      :loading="loading"
      @save="saveMaster"
      @close="edit = null"
    />

    <RoleDialog
      v-if="roleEdit !== null"
      :role-edit="roleEdit"
      :role-form="roleForm"
      :permission-catalog="permissionCatalog"
      :loading="loading"
      @save="saveRole"
      @close="roleEdit = null"
    />

    <DraftDialog
      v-if="showDraft"
      :draft-id="draftId"
      :draft="draft"
      :doc-kinds="docKinds"
      :type-options="typeOptions"
      :partner-kind="partnerKind"
      :partner-options="partnerOptions"
      :warehouses="warehouses"
      :products="products"
      :locations="locations"
      :draft-locations="draftLocations"
      :loading="loading"
      @save="saveDraft"
      @close="showDraft = false"
      @add-line="addLine"
      @remove-line="i => draft.lines.splice(i, 1)"
    />
  </div>
</template>
