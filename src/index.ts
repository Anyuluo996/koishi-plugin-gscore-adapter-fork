import { Context, Schema, Logger } from 'koishi';
import { GsuidCoreClient } from './client';
import { genToCoreMessage } from './message';
import { DataService } from '@koishijs/plugin-console';
import { createCustomFile } from './custom-file';
import { resolve } from 'path';
import { SessionEventManager, SessionEventManagerMap } from './event-manager';

export const reusable = true; // 声明此插件可重用，允许开启多个插件实例

export const inject = ['database'];

declare module '@koishijs/plugin-console' {
    namespace Console {
        interface Services {
            // 支持动态 gscore-custom-{botId} 服务名
            [key: `gscore-custom-${string}`]: string[];
        }
    }
}
export const name = 'gscore-adapter';

export const logger = new Logger(name);
export interface Config {
    isWss: boolean;
    isHttps: boolean;
    botId: string;
    host: string;
    port: number;
    wsPath: string;
    dev: boolean;
    figureSupport: boolean;
    httpPath: string;
    imgType: 'image' | 'img';
    passive: boolean;
    // --- 配置项变更 ---
    allowedSelfIds: string[]; // 改为机器人的ID列表
    wsToken: string; // Core 鉴权 Token (通过 URL 参数传递)
}

export const Config: Schema<Config> = Schema.object({
    isWss: Schema.boolean().default(false).description('是否使用wss'),
    isHttps: Schema.boolean().default(false).description('是否使用https'),
    botId: Schema.string().default('koishi').pattern(/^[\w.-]+$/).description('Core侧识别的BotID(用于连接路径)。多实例时各实例 botId 必须互不相同，否则内嵌页面与连接会互相冲突'),
    host: Schema.string().default('localhost').description('主机地址'),
    port: Schema.number().default(8765).description('端口'),
    wsPath: Schema.string().default('ws').description('ws路径'),
    httpPath: Schema.string().default('app/').description('http路径（网页控制台挂载前缀）。新版 GsCore 固定为 app/；仅连旧版核心时才需改回 genshinuid'),

    // --- 新增/修改配置 ---
    allowedSelfIds: Schema.array(String)
        .description('绑定机器人QQ号(Self ID)列表。设置后，此插件实例仅处理这些机器人收到的消息。留空则处理所有机器人的消息。')
        .default([]),
    wsToken: Schema.string()
        .description('Core 鉴权 Token (将作为 URL 参数 ?token=xxx 传递。本地连接可留空)')
        .default(''),
    // -------------------
    dev: Schema.boolean().description('调试输出').default(false),
    figureSupport: Schema.boolean()
        .description('兼容项：是否支持合并转发，如果当前适配器不支持，请切换为FALSE')
        .default(true),
    imgType: Schema.union(['image', 'img'])
        .description('兼容项：图片消息元素类型，新版本使用img，旧版本使用image')
        .default('img'),
    passive: Schema.boolean().description('兼容项：passive消息元素包裹，用于获取消息上下文').default(true),
});

export function apply(ctx: Context, config: Config) {
    // 使用 botId 作为唯一标识，支持多实例
    const serviceName = `gscore-custom-${config.botId}`;

    class GSCOREProvider extends DataService<string[]> {
        constructor(ctx: Context) {
            super(ctx, serviceName as `gscore-custom-${string}`);
        }

        async get() {
            return [config.host, config.port.toString(), config.isHttps ? 'https:' : 'http:', config.httpPath];
        }
    }
    ctx.plugin(GSCOREProvider);
    ctx.inject(['console'], (ctx) => {
        ctx.console.addEntry({
            dev: resolve(__dirname, '../client/index.ts'),
            prod: resolve(__dirname, '../dist'),
        }, () => ({
            // 把实例配置的 botId 传给客户端 entry，用于生成多实例页面路径
            botId: config.botId,
        }));
    });
    const client = new GsuidCoreClient();
    createCustomFile(ctx);
    ctx.on('ready', () => {
        client.createWs(ctx, config);
    });
    ctx.on('message', (session) => {
        // --- 机器人绑定逻辑 ---
        // session.selfId 是接收消息的机器人ID
        if (config.allowedSelfIds && config.allowedSelfIds.length > 0) {
            // 如果配置了列表，但当前收到消息的机器人ID不在列表中，则忽略
            if (!config.allowedSelfIds.includes(session.selfId)) {
                return;
            }
        }
        // --------------------

        if (config.dev) {
            session.elements.forEach(logger.info);
            logger.info(session);
        }
        genToCoreMessage(session, ctx).then((message) => {
            // 确保连接已打开
            if (!client.ws || client.ws.readyState !== client.ws.OPEN) {
                // 连接没好时不发消息，防止报错
                return;
            }
            client.ws.send(Buffer.from(JSON.stringify(message)));
            if (message.msg_id) {
                new SessionEventManager(session, message.msg_id, config);
            }
        });
    });
    ctx.on('dispose', () => {
        client.isDispose = true;
        if (client.ws) client.ws.close();
    });
}
