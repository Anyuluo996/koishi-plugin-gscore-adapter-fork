import { Context } from '@koishijs/client';
import { defineComponent, h } from 'vue';
import Page from './page.vue';
import './icon';

interface EntryConfig {
    botId?: string;
}

/** 解包 loader 传入的 config：它是 ref(data) 包装，裸数据在 .value 里 */
function unwrapConfig(config: unknown): EntryConfig | undefined {
    const raw: any = config;
    if (!raw || typeof raw !== 'object') return undefined;
    return raw.__v_isRef ? raw.value : raw;
}

export default (ctx: Context, config?: unknown) => {
    const botId = unwrapConfig(config)?.botId;
    // 动态生成页面路径，支持多实例
    const path = `/gsuid-core/${botId || 'default'}`;
    // 把 botId 以 props 注入页面组件，页面内部不再依赖路由参数
    const Wrapped = defineComponent({ name: 'GscorePage', setup: () => () => h(Page, { botId: botId || 'default' }) });
    ctx.page({
        // 显式 id 含 botId：默认 id 取路径首段，多实例会互相覆盖导航条目（pages 按 id 存储只留一条）
        id: `gscore-${botId || 'default'}`,
        name: `早柚核心 (${botId || 'default'})`,
        icon: 'gscore',
        path,
        component: Wrapped,
    });
};
