import { Context } from '@koishijs/client';
import Page from './page.vue';
import './icon';

export default (ctx: Context) => {
    // 动态生成页面路径，支持多实例
    const path = `/gsuid-core/${ctx.config.botId || 'default'}`;
    ctx.page({
        name: '早柚核心',
        icon: 'gscore',
        path,
        component: Page,
    });
};
