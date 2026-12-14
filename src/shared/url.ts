export function normalizeChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Base URL 不能为空');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`无效的 Base URL: ${baseUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL 必须以 http:// 或 https:// 开头');
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  if (normalizedPath.endsWith('/chat/completions')) {
    parsed.pathname = normalizedPath;
    return parsed.toString();
  }

  if (normalizedPath === '' || normalizedPath === '/') {
    parsed.pathname = '/v1/chat/completions';
  } else {
    parsed.pathname = `${normalizedPath}/chat/completions`;
  }

  return parsed.toString();
}

export function extractHostname(urlString: string | undefined): string {
  if (!urlString) return '';
  try {
    const u = new URL(urlString);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return '';
    }
    return u.hostname;
  } catch {
    return '';
  }
}

export function isLocalhostUrl(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl.trim());
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '0.0.0.0';
  } catch {
    return false;
  }
}
