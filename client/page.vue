<template>
    <div style="text-align: center;position: absolute;width: calc(100% - 64px);height: calc(100% - 28px);left: 64px;">
        <div v-if="!iframeSupport">配置未就绪，请稍后重试（页面会随配置到达自动更新）</div>
        <iframe v-else ref="frame" frameborder="0" width="100%" height="100%" scrolling="no" :src="host"> </iframe>
    </div>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { store } from '@koishijs/client';
export default defineComponent({
    // botId 由入口（client/index.ts）通过 props 传入；
    // 不从 @koishijs/client 导入 useRoute——koishi webui 5.30.x 的共享 client.js 无此导出，
    // 导入不存在的导出名会让整个 entry 模块实例化失败、页面无法注册
    props: {
        botId: { type: String, default: '' },
    },
    setup(props) {
        // 响应式读取：配置数据（gscore-custom-<botId>）在页面打开后才到达时能自动补渲染
        const custom = computed(() => store[`gscore-custom-${props.botId || 'default'}`] as string[] | undefined);
        const host = computed(() => {
            const customValue = custom.value;
            if (!customValue) return '';
            const [hostname, port, protocol, path] = customValue;
            return `${protocol}//${hostname}:${port}/${path}`;
        });
        return {
            host,
            iframeSupport: computed(() => !!custom.value),
        }
    }
})
</script>
