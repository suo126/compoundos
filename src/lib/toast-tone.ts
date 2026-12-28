import type { ToastTone } from '@/types/compound';

export type { ToastTone };

const VALID_TOAST_TONES = new Set<ToastTone>([
  'success',
  'info',
  'warning',
  'error',
]);

const ERROR_TONE_PATTERN =
  /(失败|异常|错误|未能|无法|请先|请输入有效|尚未配置|未配置|请检查|权限|失效|重试|未成功|未完成|未入账|不能为空|格式不正确|无效|不可用|受阻|报错|过期)/;

const SUCCESS_TONE_PATTERN =
  /(成功|完成|达成|通关|突破|履约|已保存|已更新|已入库|已入账|已记录|已记下|已记入|已复制|已导出|已导入|已新增|已添加|已归档|已结账|已解锁|已钉选|已打卡|已同步|已刷新|已排入|已删除|已清除|已载入|已移入|已延续|已升格|已生成|已切换|已点亮|已标记|已重置|已存入|已提交|已开启|新\s*PR)/;

/**
 * Resolve semantic toast tone with strict priority:
 * 1. Explicit tone always wins.
 * 2. Positive XP reward defaults to 'success'.
 * 3. Error/validation/network/permission keywords map to 'error'.
 * 4. Completion/confirmation keywords map to 'success'.
 * 5. Neutral/informational messages fall back to 'info'.
 */
export function resolveToastTone(
  message: string,
  xp?: number,
  tone?: ToastTone,
): ToastTone {
  if (tone && VALID_TOAST_TONES.has(tone)) {
    return tone;
  }

  if (typeof xp === 'number' && Number.isFinite(xp) && xp > 0) {
    return 'success';
  }

  const clean = (message ?? '').trim();
  if (ERROR_TONE_PATTERN.test(clean)) {
    return 'error';
  }

  if (SUCCESS_TONE_PATTERN.test(clean)) {
    return 'success';
  }

  return 'info';
}
