// The street has its own renderer realm so the map keeps its runtime version.
const page = new URL('view.html', import.meta.url);
let iframe, loading;
let requestedOpen = false;
let reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function currentView() {
    return iframe?.contentWindow?.ParkStreet;
}

function open() {
    const host = document.getElementById('street-world');
    if (!host) return Promise.resolve(false);
    requestedOpen = true;
    host.hidden = false;
    if (!iframe) {
        iframe = document.createElement('iframe');
        iframe.title = '台中市政北五路街景與模擬交通';
        iframe.style.cssText = 'display:block;border:0;width:100%;height:100%;';
        loading = new Promise(resolve => {
            iframe.addEventListener('load', () => resolve(currentView()), {once:true});
            iframe.addEventListener('error', () => resolve(undefined), {once:true});
        });
        iframe.src = page.href;
        host.append(iframe);
    }
    return loading.then(view => {
        if (!requestedOpen || !view) return false;
        view.setReducedMotion(reduced);
        return view.resume();
    });
}

function close() {
    requestedOpen = false;
    currentView()?.pause();
    const host = document.getElementById('street-world');
    if (host) host.hidden = true;
}

window.MineStreet = {
    open, close,
    nextCamera() { currentView()?.nextCamera(); },
    setReducedMotion(value) {
        reduced = Boolean(value);
        currentView()?.setReducedMotion(reduced);
    },
    get status() { return currentView()?.status ?? 'idle'; }
};
