export const PAGE_NAMES = {
  dashboard: '总览',
  masters: '基础资料',
  inventory: '库存与流水',
  documents: '业务单据',
  alerts: '库存预警',
  agent: '仓储 Agent',
  users: '用户权限',
  roles: '角色权限',
  menus: '菜单配置',
};

export const MASTER_KINDS = {
  supplier: '供应商',
  customer: '客户',
  category: '商品分类',
  product: '商品',
  warehouse: '仓库',
  zone: '库区',
  location: '库位',
};

export const DOC_KINDS = {
  INBOUND: '入库',
  OUTBOUND: '出库',
  MOVE: '移库',
  ADJUST: '库存调整',
  COUNT: '盘点',
  FREEZE: '冻结',
  UNFREEZE: '解冻',
};

const BUSINESS_TYPE_LABELS = {
  PURCHASE: '采购入库',
  RETURN: '客户退货',
  SALE: '销售出库',
  TRANSFER: '调拨出库',
  SCRAP: '报废出库',
  OTHER: '其他',
};

export function displayBusinessType(key) {
  return BUSINESS_TYPE_LABELS[key] || key;
}

export function masterName(list, id) {
  return list.find(x => Number(x.id) === Number(id))?.name || `#${id}`;
}

export function emptyDocSearch() {
  return { q: '', warehouseId: '', partnerId: '', businessType: '', from: '', to: '' };
}

export function emptyMasterBusiness(props = {}) {
  return {
    contact: '',
    phone: '',
    address: '',
    remark: '',
    minStock: 0,
    maxStock: 0,
    expiryWarningDays: 30,
    unit: '',
    supplierId: '',
    categoryId: '',
    ...props,
    supplierId: props.supplierId ?? '',
    categoryId: props.categoryId ?? '',
  };
}

export function relevantMasterProperties(kind, baseProperties, business) {
  const result = { ...baseProperties };
  if (kind === 'supplier' || kind === 'customer') {
    result.contact = business.contact || '';
    result.phone = business.phone || '';
    result.address = business.address || '';
  } else if (kind === 'product') {
    result.unit = business.unit || '';
    result.supplierId = business.supplierId === '' || business.supplierId === null ? null : Number(business.supplierId);
    result.categoryId = business.categoryId === '' || business.categoryId === null ? null : Number(business.categoryId);
    result.minStock = Number(business.minStock) || 0;
    result.maxStock = Number(business.maxStock) || 0;
    result.expiryWarningDays = Number(business.expiryWarningDays) || 0;
  }
  if (business.remark || Object.hasOwn(result, 'remark')) {
    result.remark = business.remark || '';
  }
  return result;
}

export async function readErrorBody(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

export function createApiClient({ getToken, onUnauthorized }) {
  async function request(path, options = {}) {
    const requestToken = getToken();
    const headers = {
      ...(requestToken ? { Authorization: `Bearer ${requestToken}` } : {}),
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    };
    const response = await fetch(path, { ...options, headers });
    if (path !== '/api/auth/login' && requestToken !== getToken()) {
      throw Error('登录状态已变更，旧请求已丢弃');
    }
    if (!response.ok) {
      const body = await readErrorBody(response);
      if (response.status === 401) {
        onUnauthorized();
      }
      throw Error(body.message || body.detail || `请求失败 ${response.status}`);
    }
    if (response.status === 204 || response.headers.get('content-length') === '0') {
      return null;
    }
    const text = await response.text();
    if (path !== '/api/auth/login' && requestToken !== getToken()) {
      throw Error('登录状态已变更，旧请求已丢弃');
    }
    return text ? JSON.parse(text) : null;
  }

  async function allMasters(kind, signal) {
    const result = [];
    let page = 1;
    while (true) {
      const data = await request(`/api/masters/${kind}?page=${page}&size=200`, { signal });
      result.push(...data.items);
      if (result.length >= data.total) break;
      page++;
      if (page > 50) throw Error('资料超过10000条，请缩小查询范围');
    }
    return result;
  }

  return { request, allMasters };
}
