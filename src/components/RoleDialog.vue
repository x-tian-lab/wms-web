<script setup>
defineProps({
  roleEdit: { type: String, required: true },
  roleForm: { type: Object, required: true },
  permissionCatalog: { type: Array, required: true },
  loading: { type: Boolean, default: false },
});

const emit = defineEmits(['save', 'close']);
</script>

<template>
  <div class="overlay">
    <form class="dialog wide" @submit.prevent="emit('save')">
      <h2>{{ roleEdit ? '编辑角色' : '新增角色' }}</h2>
      <label>
        角色代码（大写字母 / 数字 / 下划线，2–20位）
        <input
          v-model="roleForm.code"
          :disabled="!!roleEdit"
          pattern="[A-Z][A-Z0-9_]{1,19}"
          required
        >
      </label>
      <label>
        角色名称
        <input v-model="roleForm.name" maxlength="100" required>
      </label>
      <label class="check-row">
        <input v-model="roleForm.active" type="checkbox">
        启用角色
      </label>
      <fieldset>
        <legend>后端操作权限</legend>
        <div class="permission-grid">
          <label v-for="p in permissionCatalog" :key="p" class="check-row">
            <input v-model="roleForm.permissions" type="checkbox" :value="p">
            {{ p }}
          </label>
        </div>
      </fieldset>
      <div class="toolbar">
        <button :disabled="loading">保存权限</button>
        <button type="button" class="quiet" @click="emit('close')">取消</button>
      </div>
    </form>
  </div>
</template>
