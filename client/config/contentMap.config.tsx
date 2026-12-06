import { JSX } from 'react';

import Dashboard from '../pages/Dashboard';
import Quotes from '../pages/Quotes';
import StartPage from '../pages/Start';
import Peripheral from '../pages/Peripheral';
import ImageStage from '../pages/ImageStage';
import Release from '../pages/Release';
import Drives from '../pages/Drives';
import HardwareLab from '../pages/HardwareLab';

// 仅注册当前保留的模块页面
const contentMap: Record<string, JSX.Element> = {
  start: <StartPage />,
  dashboard: <Dashboard />,
  'typing-practice': <Quotes />,
  peripheral: <Peripheral />,
  'image-stage': <ImageStage />,
  release: <Release />,
  drives: <Drives />,
  'hardware-lab': <HardwareLab />,
};
export default contentMap;
