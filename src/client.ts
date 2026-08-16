import type { Context } from 'koishi';
import { logger, type Config } from './index';
import WebSocket from 'ws';
import { findChannelId, parseCoreMessage, wrapPassive } from './message';
import { SessionEventManagerMap } from './event-manager';

export class GsuidCoreClient {
    reconnectInterval = 5000;

    isDispose = false;

    ws!: WebSocket;
    public createWs(ctx: Context, config: Config): void {
        // 构建 WebSocket URL，添加 token 查询参数
        let url = `${config.isWss ? 'wss' : 'ws'}://${config.host}:${config.port}/${config.wsPath}/${config.botId}`;

        // 如果配置了 wsToken，添加到 URL 查询参数中
        if (config.wsToken && config.wsToken.trim().length > 0) {
            url += `?token=${encodeURIComponent(config.wsToken.trim())}`;
            if (config.dev) logger.info(`Using token authentication`);
        } else {
            if (config.dev) logger.info(`No token configured, relying on TRUSTED_IPS`);
        }

        this.ws = new WebSocket(url);
        this.ws.on('open', () => {
            if (config.dev) logger.info(`与[gsuid-core]成功连接! Bot_ID: ${config.botId}`);
        });
        this.ws.on('error', (err) => {
            logger.error(`与[gsuid-core]连接时发生错误: ${err}`);
        });
        this.ws.on('close', (err) => {
            logger.error(`与[gsuid-core]连接断开: ${err}`);
            if (!this.isDispose) {
                setTimeout(() => {
                    if (config.dev) logger.info(`自动连接core服务器失败...${this.reconnectInterval / 1000}秒后重新连接...`);
                    this.createWs(ctx, config);
                }, this.reconnectInterval);
            } else {
                if (config.dev) logger.info('已经重载实例或停用插件，当前实例不再自动重连');
            }
        });
        this.ws.on('message', (data) => {
            try {
                const message = JSON.parse(data.toString());
                if (config.dev) logger.info(data.toString());
                if (message.target_id == null) {
                    message.content.forEach((element) => {
                        if (config.dev) logger.info(`收到[gsuid-core]日志消息: ${element.data}`);
                    });
                } else {
                    if (config.dev) logger.info(message);

                    // 这里虽然能获取到所有 Bot，但 Core 发送过来时会带有 bot_self_id
                    // 只要 Core 端记录的 Bot ID 正确，这里通常不需要额外过滤
                    // 即使过滤，也是在这里检查 message.bot_self_id

                    const bot = ctx.bots[`${message.bot_id}:${message.bot_self_id}`];
                    if (bot == null) return;

                    // 双重保险：如果设定了允许的机器人，且 Core 发过来的 self_id 不在列表里，也可以拦截（可选）
                    if (config.allowedSelfIds && config.allowedSelfIds.length > 0 && !config.allowedSelfIds.includes(message.bot_self_id)) {
                        return;
                    }

                    let parsed = parseCoreMessage(message, config);
                    if (config.figureSupport) {
                        if (message.msg_id && config.passive) {
                            parsed = wrapPassive(parsed, message.msg_id);
                        }
                        if (message.msg_id && SessionEventManagerMap.get(message.msg_id)) {
                            SessionEventManagerMap.get(message.msg_id)?.triggerEvent({ message: parsed, id: message.msg_id });
                        } else {
                            if (message.target_type === 'group') {
                                bot.sendMessage(message.target_id, parsed, message.target_id);
                            } else if (message.target_type === 'direct') {
                                bot.sendPrivateMessage(message.target_id, parsed);
                            }
                            if (message.target_type === 'channel') {
                                const id = findChannelId(message) ?? message.target_id;
                                bot.sendMessage(id, parsed, message.target_id);
                            }
                        }
                    } else {
                        // 先处理 SessionEventManager 事件（如果有）
                        if (message.msg_id && SessionEventManagerMap.get(message.msg_id)) {
                            SessionEventManagerMap.get(message.msg_id)?.triggerEvent({ message: parsed, id: message.msg_id });
                        } else {
                            // 没有事件管理器时，遍历发送每个元素
                            parsed.flat().forEach((element) => {
                                const p = message.msg_id && config.passive ? wrapPassive([element], message.msg_id) : [element];
                                if (message.target_type === 'group') {
                                    bot.sendMessage(message.target_id, p, message.target_id);
                                } else if (message.target_type === 'direct') {
                                    bot.sendPrivateMessage(message.target_id, p);
                                } else if (message.target_type === 'channel') {
                                    const id = findChannelId(message) ?? message.target_id;
                                    bot.sendMessage(id, p, message.target_id);
                                }
                            });
                        }
                    }
                }
            } catch (error) {
                logger.error(`Parse message failed: ${error}`);
            }
        });
    }
}
