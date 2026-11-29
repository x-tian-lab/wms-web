<script setup>
defineProps({
  edit: { type: Number, required: true },
  kind: { type: String, required: true },
  kinds: { type: Object, required: true },
  form: { type: Object, required: true },
  masterBusiness: { type: Object, required: true },
  warehouses: { type: Array, required: true },
  zones: { type: Array, required: true },
  categories: { type: Array, required: true },
  suppliers: { type: Array, required: true },
  loading: { type: Boolean, default: false },
});

const emit = defineEmits(['save', 'close']);
</script>

<template>
  <div class="overlay">
    <form class="dialog" @submit.prevent="emit('save')">
      <h2>{{ edit ? '编辑' : '新增' }}{{ kinds[kind] }}</h2>
      <label>
        编码
        <input v-model="form.code" required maxlength="80">
      </label>
      <label>
        名称
        <input v-model="form.name" required maxlength="200">
      </label>
      <label v-if="['category', 'zone', 'location'].includes(kind)">
        父级
        <select v-model="form.parentId" :required="kind !== 'category'">
          <option value="">无</option>
          <option
            v-for="p in kind === 'zone' ? warehouses : kind === 'location' ? zones : categories.filter(c => c.id !== edit)"
            :key="p.id"
            :value="p.id"
          >
            {{ p.name }} #{{ p.id }}
          </option>
        </select>
      </label>
      <template v-if="['supplier', 'customer'].includes(kind)">
        <label>
          联系人
          <input v-model="masterBusiness.contact" maxlength="100">
        </label>
        <label>
          联系电话
          <input v-model="masterBusiness.phone" maxlength="100">
        </label>
        <label>
          地址
          <input v-model="masterBusiness.address" maxlength="300">
        </label>
      </template>
      <template v-if="kind === 'product'">
        <label>
          单位
          <input v-model="masterBusiness.unit" maxlength="20">
        </label>
        <label>
          供应商
          <select v-model="masterBusiness.supplierId">
            <option value="">未指定</option>
            <option v-for="p in suppliers" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </label>
        <label>
          商品分类
          <select v-model="masterBusiness.categoryId">
            <option value="">未指定</option>
            <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
        </label>
        <div class="line-form">
          <label>
            安全库存下限
            <input v-model.number="masterBusiness.minStock" type="number" min="0" step="0.001">
          </label>
          <label>
            安全库存上限（0不设）
            <input v-model.number="masterBusiness.maxStock" type="number" min="0" step="0.001">
          </label>
          <label>
            临期预警天数
            <input v-model.number="masterBusiness.expiryWarningDays" type="number" min="0" max="3650">
          </label>
        </div>
      </template>
      <label>
        备注
        <textarea v-model="masterBusiness.remark" rows="2" maxlength="1000"></textarea>
      </label>
      <details>
        <summary>其他扩展属性</summary>
        <textarea v-model="form.properties" rows="4" aria-label="扩展属性JSON"></textarea>
      </details>
      <div class="toolbar">
        <button :disabled="loading">保存</button>
        <button type="button" class="quiet" @click="emit('close')">取消</button>
      </div>
    </form>
  </div>
</template>
