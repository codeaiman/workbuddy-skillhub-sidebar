/**
 * skillhub-search federation remote entry
 *
 * 遵循 WorkBuddy 内置扩展的 module-federation 契约：
 *   - 导出 get(module) / init(shareScope) / dynamicLoadingCss
 *   - moduleMap['./Main'] 返回 () => import(...) 的 promise
 *   - 被暴露模块需导出 default（宿主按 exportSet 判定）
 *
 * 宿主加载路径：
 *   wb-extension://skillhub-search/ui/assets/remoteEntry.js?v=<version>&wbs=bundled
 *
 * 缓存说明：宿主加载 URL 为 remoteEntry.js?v=<extension.json version>，
 * 改 Main.js 时必须同步 bump extension.json / distribution.json 的 version 与本文件的 BUILD_STAMP。
 */
const BUILD_STAMP = '1.1.0';

const currentImports = {};
const exportSet = new Set(['Module', '__esModule', 'default', '_export_sfc']);
const seen = {};

const moduleMap = {
  './Main': () => {
    return __federation_import(`./Main.js?v=${BUILD_STAMP}`).then((module) => {
      // 被暴露模块需导出 default（宿主按 exportSet 判定）
      return Object.keys(module).every((item) => exportSet.has(item)) ? () => module.default : () => module;
    });
  },
};

const dynamicLoadingCss = (cssFilePaths, dontAppendStylesToHead, exposeItemName) => {
  const metaUrl = import.meta.url;
  if (typeof metaUrl === 'undefined') {
    console.warn('The remote style takes effect only when the build.target option is higher than "es2020".');
    return;
  }
  const curUrl = metaUrl.substring(0, metaUrl.lastIndexOf('remoteEntry.js'));
  const base = './';
  cssFilePaths.forEach((cssPath) => {
    let href = '';
    const cleanBaseUrl = base.replace(/\/$/, '');
    const cleanCssPath = cssPath.replace(/^\//, '');
    const cleanCurUrl = curUrl.replace(/\/$/, '');
    if (cleanCurUrl.includes(cleanBaseUrl)) {
      href = [cleanCurUrl, cleanCssPath].filter(Boolean).join('/');
    } else {
      href = [cleanCurUrl + cleanBaseUrl, cleanCssPath].filter(Boolean).join('/');
    }
    if (dontAppendStylesToHead) {
      const key = 'css__skillhub-search__' + exposeItemName;
      window[key] = window[key] || [];
      window[key].push(href);
      return;
    }
    if (href in seen) return;
    seen[href] = true;
    const element = document.createElement('link');
    element.rel = 'stylesheet';
    element.href = href;
    document.head.appendChild(element);
  });
};

async function __federation_import(name) {
  currentImports[name] ??= import(name);
  return currentImports[name];
}

const get = (module) => {
  if (!moduleMap[module]) throw new Error('Can not find remote module ' + module);
  return moduleMap[module]();
};

const init = (shareScope) => {
  globalThis.__federation_shared__ = globalThis.__federation_shared__ || {};
  Object.entries(shareScope || {}).forEach(([key, value]) => {
    for (const [versionKey, versionValue] of Object.entries(value || {})) {
      const scope = versionValue.scope || 'default';
      globalThis.__federation_shared__[scope] = globalThis.__federation_shared__[scope] || {};
      const shared = globalThis.__federation_shared__[scope];
      (shared[key] = shared[key] || {})[versionKey] = versionValue;
    }
  });
};

export { dynamicLoadingCss, get, init };
