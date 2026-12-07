// App.tsx
import './styles/main.css';
import Taskbar from './layout/taskbar';
import contentMap from './config/contentMap.config';
import { DrawerPage } from './layout/drawer';
import { MsgContainer, useMsg } from './components/Msg';
import useAppStore from './stores/app';
import { useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import BuildProgress from './pages/BuildProgress';
import WallpaperLayer from './components/WallpaperLayer';
import useWallpaperStore from './stores/wallpaper';
import ScreenshotPrompt from './components/ScreenshotPrompt';
import ScreenshotAutoSaveToast from './components/ScreenshotAutoSaveToast';

function MainApp() {
  const activeItem = useAppStore((state) => state.activeItem);
  const setActiveItem = useAppStore((state) => state.setActiveItem);
  const serverpush = useAppStore((state) => state.serverpush);
  const wallpaper = useWallpaperStore((state) => state.wallpaper);
  const { showMsg } = useMsg();

  // 使用 ref 存储 showMsg，避免依赖变化导致 useEffect 重复执行
  const showMsgRef = useRef(showMsg);
  showMsgRef.current = showMsg;

  // 已下线模块（如频道）可能残留在 localStorage，自动回到首页
  useEffect(() => {
    if (!contentMap[activeItem]) {
      setActiveItem('start');
    }
  }, [activeItem, setActiveItem]);

  // ---------- SSE 连接（保持原有逻辑）----------
  useEffect(() => {
    if (!serverpush) return;
    const eventSource = new EventSource('http://127.0.0.1:3007/notice/sse');
    eventSource.onmessage = (event) => {
      const data = JSON.parse(event.data);
      showMsgRef.current(data.message, 'info', 3000);
    };
    eventSource.onopen = () => {
      showMsgRef.current('已连接到服务器', 'success', 2000);
    };
    eventSource.onerror = () => {
      console.error('SSE错误');
      showMsgRef.current('连接断开，正在重试...', 'error', 3000);
    };
    return () => eventSource.close();
  }, [serverpush]);

  return (
    <>
      <div className="relative h-screen overflow-hidden">
        <WallpaperLayer />
        <div
          className={`app-container relative z-10 flex h-full flex-col overflow-hidden rounded-xl bg-neutral-950 ${
            wallpaper ? 'wallpaper-active' : ''
          }`}
        >
          <main className="main-content scroll-none min-h-0 flex-1 overflow-y-auto">
            {contentMap[activeItem] ?? contentMap.start}
          </main>
          <Taskbar />
          <DrawerPage />
        </div>
      </div>
      <ScreenshotPrompt />
      <ScreenshotAutoSaveToast />
      <MsgContainer />
    </>
  );
}

/** 进度窗口复用同一份前端资源，但使用独立窗口标签，不渲染主界面 */
const isBuildProgressWindow = (() => {
  try {
    return getCurrentWindow().label === 'build-progress';
  } catch {
    return false;
  }
})();

function App() {
  return isBuildProgressWindow ? <BuildProgress /> : <MainApp />;
}

export default App;
