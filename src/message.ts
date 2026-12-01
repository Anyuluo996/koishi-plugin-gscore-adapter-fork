import { type Context, Session, h, segment } from 'koishi';
import { Config, logger } from '.';
import { mkdirSync, writeFileSync } from 'fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'path';

interface Message {
    type?: string;
    data?: any;
}
interface ToCoreMessage {
    bot_id: string | 'bot';
    bot_self_id: string;
    msg_id: string;
    user_type: string | 'group' | 'direct' | 'channel' | 'sub_channel';
    group_id?: string;
    user_id?: string;
    user_pm: number;
    content: Message[];
}

interface FromCoreMessage {
    bot_id: string | 'bot';
    bot_self_id: string;
    msg_id: string;
    target_type: string | 'group' | 'direct' | 'channel' | 'sub_channel';
    target_id: string;
    content: Message[];
}

const genUserType = (session: Session): string => {
    if ((session as any).subsubtype) {
        if (session.subtype === 'group') {
            return 'group';
        } else if (session.subtype === 'private') {
            return 'direct';
        } else if (session.subtype === 'channel') {
            return 'channel';
        } else if (session.subtype === 'sub_channel') {
            return 'sub_channel';
        } else if (session?.event?.channel != null) {
            return 'channel';
        } else {
            return 'unknown';
        }
    } else {
        //cc数据变化
        if (session?.event?.channel) {
            if (session?.event?.channel.type === 0) return 'channel';
            if (session?.event?.channel.type === 1) return 'direct';
            if (session?.event?.channel.type != null) return 'channel';
        } else {
            return 'unknown';
        }
    }
};

const genUserPermission = async (session: Session, ctx: Context): Promise<number> => {
    if (ctx.database) {
        const user = await ctx.database.getUser(session.platform, session.userId);
        if (user?.authority >= 4) {
            return 6 - user.authority > 0 ? 6 - user.authority : 1;
        }
    }
    if (session.channelId?.startsWith('private:')) {
        if (session.author?.roles?.includes('admin' as any)) {
            return 3;
        }
        if (session.author?.roles?.includes('owner' as any)) {
            return 2;
        }
        return 6;
    } else {
        return 6;
    }
};

const genContent = async (session: Session): Promise<Message[]> => {
    const m: Message[] = [];

    // 1. 处理当前消息的元素
    if (session.elements) {
        for (const item of session.elements) {
            if (item.type === 'at') {
                m.push({
                    type: item.type,
                    data: item.attrs.id,
                });
            }

            if (item.type === 'img') {
                m.push({
                    type: item.type,
                    data: item.attrs.src,
                });
            }

            if (item.type === 'image') {
                m.push({
                    type: item.type,
                    data: item.attrs.url,
                });
            }

            if (item.type === 'text') {
                m.push({
                    type: item.type,
                    data: item.attrs.content,
                });
            }

            if (item.type === 'quote') {
                m.push({
                    type: 'reply',
                    data: item.attrs.id,
                });
            }

            if (item.type === 'file') {
                try {
                    const fileName = item.attrs.name ?? 'unknown';
                    // OneBot 适配器把地址放在 src（= url || file）且删除 url；Satori 标准是 url
                    const fileValue: string | undefined = item.attrs.src ?? item.attrs.url ?? item.attrs.file;
                    let fileData: string;

                    const downloadBase64 = async (url: string): Promise<string> => {
                        const res = await session.app.http.file(url);
                        return Buffer.from(res.data).toString('base64');
                    };

                    if (!fileValue) {
                        logger.warn('文件消息缺少 src/url/file 属性，跳过');
                        continue;
                    } else if (fileValue.startsWith('base64://')) {
                        fileData = fileValue.slice('base64://'.length);
                    } else if (fileValue.startsWith('data:')) {
                        // data:[<mime>][;base64],<data>，仅支持 base64 形式
                        const idx = fileValue.indexOf(',');
                        if (idx < 0 || !fileValue.slice(0, idx).includes('base64')) {
                            logger.warn(`文件消息为非 base64 的 data URI，跳过: ${fileValue.slice(0, 32)}`);
                            continue;
                        }
                        fileData = fileValue.slice(idx + 1);
                    } else if (/^https?:\/\//i.test(fileValue)) {
                        fileData = await downloadBase64(fileValue);
                    } else {
                        // 本地路径或裸文件名，无法直接 HTTP 下载，走 OneBot get_file 换取下载地址
                        const internal = (session.bot as any)?.internal;
                        const info = await internal?._get?.('get_file', { file: fileValue });
                        const url: string | undefined = info?.url;
                        if (typeof url === 'string' && url.startsWith('base64://')) {
                            fileData = url.slice('base64://'.length);
                        } else if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
                            fileData = await downloadBase64(url);
                        } else {
                            logger.warn(`无法获取文件 ${fileName} 的下载地址（get_file 未返回可用 url），跳过`);
                            continue;
                        }
                    }

                    const content = `${fileName}|${fileData}`;
                    m.push({
                        type: item.type,
                        data: content,
                    });
                } catch (error) {
                    logger.error(`下载文件失败: ${error}`);
                }
            }
        }
    }

    // 2. 补全逻辑：从引用消息中提取图片
    // 如果是引用回复(ww评分)，Core需要上下文中的图片，这里将其加入content列表
    if (session.quote?.elements) {
        for (const item of session.quote.elements) {
            if (item.type === 'img') {
                m.push({
                    type: item.type,
                    data: item.attrs.src,
                });
            }
            if (item.type === 'image') {
                m.push({
                    type: item.type,
                    data: item.attrs.url,
                });
            }
        }
    }

    return m;
};

export const genToCoreMessage = async (session: Session, ctx: Context): Promise<ToCoreMessage> => {
    return {
        bot_id: session.platform,
        bot_self_id: session.selfId,
        msg_id: session.messageId,
        user_type: genUserType(session),
        group_id: session.channelId?.startsWith('private:') ? null : session.channelId,
        user_id: session.userId,
        user_pm: await genUserPermission(session, ctx),
        content: await genContent(session),
    };
};

// --- 修改后的 parseMessage 函数 ---
export const parseMessage = (message: Message, messageId: string, config: Config) => {
    // 1. 优先处理不需要渲染的元数据类型
    if (message.type === 'group') return null;

    // 普通 QQ 无按钮渲染权限，将 buttons 降级为文字命令提示（对齐 gsuid_core unsuported_platform 逻辑）
    // data 结构: List<List[Button]]，每个 Button 含 {text, data, action}；action: 0 为跳转链接，2 为命令
    if (message.type === 'buttons') {
        const rows = message.data as any[];
        if (!Array.isArray(rows)) return null;
        const cmds: string[] = [];
        const links: string[] = [];
        for (const row of rows) {
            if (!Array.isArray(row)) continue;
            for (const btn of row) {
                if (!btn || typeof btn !== 'object') continue;
                if (btn.action === 0 && btn.data) {
                    // 跳转按钮：渲染为 text(链接)
                    links.push(`${btn.text || ''}(${btn.data})`);
                } else if (btn.data) {
                    cmds.push(btn.data);
                }
            }
        }
        const parts: string[] = [];
        if (cmds.length) parts.push(`请输入以下命令之一:\n${cmds.join('\n')}`);
        if (links.length) parts.push(links.join('\n'));
        return parts.length ? segment.text(parts.join('\n')) : null;
    }
    // template_buttons / markdown / template_markdown 无渲染权限，静默丢弃
    if (message.type === 'template_buttons') return null;
    if (message.type === 'markdown') return null;
    if (message.type === 'template_markdown') return null;
    // core link 发送模式在 image 后固定附加 image_size(宽,高) 尺寸段，无需渲染，跳过即可
    // （此前未处理导致 node 内遇到该段直接 throw，整条合并转发被丢弃，扫码登录二维码无法送达）
    if (message.type === 'image_size') return null;

    if (message.type === 'text') return segment.text(message.data);

    if (message.type === 'image') {
        if (message.data.startsWith('link://')) {
            const [_, url] = message.data.split('link://');
            if (config.imgType === 'img') {
                return h('img', { src: url });
            } else {
                return h('image', { url, src: url });
            }
        }
        if (config.imgType === 'img') {
            return h('img', { src: message.data.replace('base64://', 'data:image/png;base64,') });
        } else {
            return h('image', { url: message.data.replace('base64://', 'data:image/png;base64,') });
        }
    }

    if (message.type === 'at') return segment.at(message.data);

    if (message.type === 'reply') {
        if (!message.data) return null;
        return h('quote', { id: message.data });
    }

    if (message.type === 'file') {
        const [name, file] = message.data.split('|');
        const id = randomUUID();
        mkdirSync(`./data`, { recursive: true });
        writeFileSync(`./data/${id}`, file, 'base64');
        const location = resolve(join('.', 'data'), id);
        return h('custom-file', { name, location });
    }

    if (message.type === 'node') {
        if (config.figureSupport) {
            const result = h('figure');
            message.data.forEach((item) => {
                let parsedItem: ReturnType<typeof parseMessage>;
                try {
                    parsedItem = parseMessage(item, messageId, config);
                } catch (e) {
                    // 单个子项解析失败只跳过该项，不让整条合并转发被丢弃
                    logger.warn(`node 子项解析失败，已跳过: ${(e as Error).message}`, item);
                    return;
                }
                // 只有解析出有效内容才添加
                if (parsedItem) {
                    const attrs = {
                        nickname: '小助手',
                    };
                    result.children.push(h('message', attrs, parsedItem));
                }
            });
            return result;
        }
        // 关键修复：处理 node 内部递归时，过滤掉返回 null/undefined 的元素（如 group）
        return message.data
            .map((i) => {
                try {
                    return parseMessage(i, messageId, config);
                } catch (e) {
                    // 单个子项解析失败只跳过该项，不让整条合并转发被丢弃
                    logger.warn(`node 子项解析失败，已跳过: ${(e as Error).message}`, i);
                    return null;
                }
            })
            .filter((item) => item != null);
    }

    // 如果运行到这里，说明是未知的消息类型
    throw new Error(`Unknown message type: ${message.type}`);
};
/**
 * parse从core传来的消息
 */
// --- 修改后的 parseCoreMessage 函数 ---
export const parseCoreMessage = (message: FromCoreMessage, config: Config): segment[] => {
    const segments: segment[] = [];
    for (const item of message.content) {
        try {
            const parsed = parseMessage(item, message.msg_id, config);
            // 过滤掉 null 或 undefined (例如 group 类型返回了 null)
            if (parsed != null) {
                if (Array.isArray(parsed)) {
                    segments.push(...parsed);
                } else {
                    segments.push(parsed);
                }
            }
        } catch (e) {
            // 捕获错误并打印，防止单条消息解析失败导致整个处理崩溃
            logger.error(`Error parsing message item: ${e.message}`, item);
        }
    }
    return segments;
};

export const wrapPassive = (segments: segment[], messageId: string): segment[] => {
    return [h('passive', { messageId }), ...segments];
};

/**
 * 查询group分组中的id
 */
export const findChannelId = (message: FromCoreMessage): string | null => {
    const group = message.content.find((item) => item.type === 'group');
    return group?.data;
};
