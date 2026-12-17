/**
 * 图片下载工具函数
 * 统一处理 Bug 和需求的图片下载逻辑
 */

import { ZentaoLegacyAPI } from '../zentaoLegacyApi.js';
import fs from 'fs';
import path from 'path';

export interface DownloadedImage {
    url: string;
    base64?: string;
    mimeType?: string;
    size?: number;
    success: boolean;
    error?: string;
}

/**
 * 通过文件头魔数识别图片 MIME 类型，非图片返回 null
 */
export function detectImageMime(buffer: Buffer): string | null {
    if (!buffer || buffer.length < 12) {
        return null;
    }
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
        return 'image/png';
    }
    if (buffer[0] === 0xFF && buffer[1] === 0xD8) {
        return 'image/jpeg';
    }
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
        return 'image/gif';
    }
    if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
        return 'image/webp';
    }
    if (buffer[0] === 0x42 && buffer[1] === 0x4D) {
        return 'image/bmp';
    }
    return null;
}

/**
 * 带超时的图片下载
 * @param zentaoApi Zentao API 实例
 * @param url 图片 URL
 * @param timeoutMs 超时时间（毫秒），默认 15 秒
 * @returns 下载结果
 */
async function downloadImageWithTimeout(
    zentaoApi: ZentaoLegacyAPI,
    url: string,
    timeoutMs: number = 15000
): Promise<DownloadedImage> {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<DownloadedImage>((resolve) => {
        timerId = setTimeout(() => {
            resolve({
                url,
                success: false,
                error: `下载超时（${timeoutMs}ms）`
            });
        }, timeoutMs);
    });

    const downloadPromise = (async (): Promise<DownloadedImage> => {
        try {
            const imageBuffer = await zentaoApi.downloadStoryImage(url);
            const mimeType = detectImageMime(imageBuffer);
            if (!mimeType) {
                return {
                    url,
                    success: false,
                    error: '下载内容不是有效图片'
                };
            }
            const base64Image = imageBuffer.toString('base64');

            return {
                url,
                base64: base64Image,
                mimeType,
                size: imageBuffer.length,
                success: true
            };
        } catch (error) {
            return {
                url,
                success: false,
                error: error instanceof Error ? error.message : String(error)
            };
        }
    })();

    // 使用 Promise.race 实现超时控制
    try {
        return await Promise.race([downloadPromise, timeoutPromise]);
    } finally {
        if (timerId !== undefined) {
            clearTimeout(timerId);
        }
    }
}

/**
 * 下载图片列表
 * @param zentaoApi Zentao API 实例
 * @param imageUrls 图片 URL 列表
 * @param parallel 是否并行下载（默认 true）
 * @param timeoutMs 单张图片超时时间（毫秒），默认 15 秒
 * @returns 下载结果数组
 */
export async function downloadImages(
    zentaoApi: ZentaoLegacyAPI,
    imageUrls: string[],
    parallel: boolean = true,
    timeoutMs: number = 15000,
    concurrency: number = 4
): Promise<DownloadedImage[]> {
    if (imageUrls.length === 0) {
        return [];
    }

    if (parallel) {
        // 并发上限控制：禅道 PHP 会话锁会串行化同一 session 的请求，
        // 无上限并发（如模块批量导出几百张图）会把 Apache worker 打满、全部超时
        const limit = Math.max(1, Math.min(concurrency || 4, imageUrls.length));
        const results = new Array<DownloadedImage>(imageUrls.length);
        let nextIndex = 0;
        const worker = async (): Promise<void> => {
            while (true) {
                const index = nextIndex++;
                if (index >= imageUrls.length) {
                    return;
                }
                try {
                    results[index] = await downloadImageWithTimeout(zentaoApi, imageUrls[index], timeoutMs);
                } catch (error) {
                    results[index] = {
                        url: imageUrls[index],
                        success: false,
                        error: error instanceof Error ? error.message : String(error)
                    };
                }
            }
        };
        await Promise.all(Array.from({ length: limit }, () => worker()));
        return results;
    } else {
        // 串行下载（兼容旧逻辑），但添加超时控制
        const results: DownloadedImage[] = [];
        for (const url of imageUrls) {
            const result = await downloadImageWithTimeout(zentaoApi, url, timeoutMs);
            results.push(result);
            // 即使失败也继续下载下一张
        }
        return results;
    }
}

/**
 * 构建 MCP image 内容数组
 * 注意：不包含原始 URL，避免 Cursor 循环读取
 */
export function buildImageContent(
    downloadedImages: DownloadedImage[],
    entityType: 'bug' | 'story',
    entityId: number
): any[] {
    const content: any[] = [];
    
    downloadedImages.forEach((img, index) => {
        if (img.success && img.base64) {
            content.push({
                type: "image",
                data: img.base64,
                mimeType: img.mimeType || 'image/png',
                // 不包含 URL 信息，避免 Cursor 尝试读取原始 URL 导致循环
                // 图片已通过 base64 内嵌，无需额外 URL
            });
        }
    });

    return content;
}

/**
 * 保存图片到本地文件系统
 * @param downloadedImages 已下载的图片数组
 * @param exportDir 导出目录
 * @param entityType 实体类型（story/bug）
 * @param entityId 实体ID
 * @returns 保存结果数组，包含本地路径信息
 */
export interface SavedImage {
    originalUrl: string;
    localPath: string;
    relativePath: string;
    success: boolean;
    error?: string;
}

export async function saveImagesToDisk(
    downloadedImages: DownloadedImage[],
    exportDir: string,
    entityType: 'story' | 'bug',
    entityId: number
): Promise<SavedImage[]> {
    const imagesDir = path.join(exportDir, 'images');
    
    // 确保图片目录存在
    if (!fs.existsSync(imagesDir)) {
        fs.mkdirSync(imagesDir, { recursive: true });
    }
    
    const savedImages: SavedImage[] = [];
    
    for (let i = 0; i < downloadedImages.length; i++) {
        const img = downloadedImages[i];
        
        if (!img.success || !img.base64) {
            savedImages.push({
                originalUrl: img.url,
                localPath: '',
                relativePath: '',
                success: false,
                error: img.error || '图片下载失败'
            });
            continue;
        }
        
        try {
            // 根据 MIME 类型确定文件扩展名
            let ext = '.png';
            if (img.mimeType === 'image/jpeg' || img.mimeType === 'image/jpg') {
                ext = '.jpg';
            } else if (img.mimeType === 'image/gif') {
                ext = '.gif';
            }
            
            // 生成文件名：{entityType}_{entityId}_image_{index}{ext}
            const filename = `${entityType}_${entityId}_image_${i + 1}${ext}`;
            const localPath = path.join(imagesDir, filename);
            const relativePath = path.join('images', filename);
            
            // 将 base64 转换为 Buffer 并保存
            const imageBuffer = Buffer.from(img.base64, 'base64');
            fs.writeFileSync(localPath, imageBuffer);
            
            savedImages.push({
                originalUrl: img.url,
                localPath: localPath,
                relativePath: relativePath,
                success: true
            });
        } catch (error) {
            savedImages.push({
                originalUrl: img.url,
                localPath: '',
                relativePath: '',
                success: false,
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }
    
    return savedImages;
}

