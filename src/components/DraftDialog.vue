<script setup>
defineProps({
  draftId: { type: Number, default: null },
  draft: { type: Object, required: true },
  docKinds: { type: Object, required: true },
  typeOptions: { type: Object, required: true },
  partnerKind: { type: String, default: '' },
  partnerOptions: { type: Array, required: true },
  warehouses: { type: Array, required: true },
  products: { type: Array, required: true },
  locations: { type: Array, required: true },
  draftLocations: { type: Array, required: true },
  loading: { type: Boolean, default: false },
});

const emit = defineEmits(['save', 'close', 'addLine', 'removeLine']);
</script>

<template>
  <div class="overlay">
    <form class="dialog wide" @submit.prevent="emit('save')">
      <h2>{{ draftId ? '编辑业务草稿' : '创建业务草稿' }}</h2>
      <div class="toolbar">
        <label>
          单据类型
          <select v-model="draft.kind" :disabled="draftId !== null">
            <option v-for="(n, k) in docKinds" :key="k" :value="k">{{ n }}</option>
          </select>
        </label>
        <label>
          业务类型
          <select v-model="draft.businessType" required>
            <option v-for="(name, key) in typeOptions" :key="key" :value="key">{{ name }}</option>
          </select>
        </label>
        <label>
          仓库
          <select v-model="draft.warehouseId" required>
            <option value="" disabled>请选择仓库</option>
            <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
          </select>
        </label>
        <label v-if="['INBOUND', 'OUTBOUND'].includes(draft.kind)">
          {{ partnerKind === 'supplier' ? '供应商' : partnerKind === 'customer' ? '客户' : '往来单位（可选）' }}
          <select v-model="draft.partnerId" :required="!!partnerKind">
            <option value="">请选择</option>
            <option v-for="p in partnerOptions" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </label>
        <input v-model="draft.note" placeholder="备注" maxlength="1000">
      </div>
      <p class="muted">盘点数量表示实盘总量；库存调整填写带正负号的差额。保存草稿不会修改库存。</p>
      <div v-for="(l, i) in draft.lines" :key="i" class="line-form">
        <label>
          商品
          <select v-model="l.productId" required>
            <option value="" disabled>请选择商品</option>
            <option v-for="p in products" :key="p.id" :value="p.id">{{ p.name }} #{{ p.id }}</option>
          </select>
        </label>
        <label>
          库位
          <select v-model="l.locationId" required>
            <option value="" disabled>请选择库位</option>
            <option v-for="p in draftLocations" :key="p.id" :value="p.id">{{ p.name }} #{{ p.id }}</option>
          </select>
        </label>
        <label v-if="draft.kind === 'MOVE'">
          目标库位
          <select v-model="l.targetLocationId" required>
            <option value="" disabled>请选择目标库位</option>
            <option v-for="p in locations" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </label>
        <label>
          数量
          <input v-model.number="l.quantity" type="number" step="0.001" required>
        </label>
        <label>
          单价
          <input v-model.number="l.unitPrice" type="number" min="0" step="0.0001">
        </label>
        <label>
          批次
          <input v-model="l.batch" maxlength="80">
        </label>
        <label>
          生产日期
          <input v-model="l.productionDate" type="date">
        </label>
        <label>
          失效日期
          <input v-model="l.expiryDate" type="date">
        </label>
        <button type="button" class="quiet danger" @click="emit('removeLine', i)">移除</button>
      </div>
      <div class="toolbar">
        <button type="button" class="quiet" @click="emit('addLine')">添加明细</button>
        <button :disabled="!draft.lines.length || loading">保存草稿</button>
        <button type="button" class="quiet" @click="emit('close')">取消</button>
      </div>
    </form>
  </div>
</template>
