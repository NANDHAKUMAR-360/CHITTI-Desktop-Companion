import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ChittiProvider } from './context/ChittiContext';
import StartupIntro from './components/StartupIntro/StartupIntro';
import DashboardLayout from './layouts/DashboardLayout';
import Home from './pages/Home';
import DisplayStudio from './pages/DisplayStudio';
import DeviceMonitor from './pages/DeviceMonitor';
import AIChat from './pages/AIChat';
import Calendar from './pages/Calendar';
import ProjectOverview from './pages/ProjectOverview';
import HardwareWiring from './pages/HardwareWiring';
import Settings from './pages/Settings';
import PresentationEngine from './presentation/PresentationEngine';

function DashboardRoutes() {
  return (
    <DashboardLayout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/studio" element={<DisplayStudio />} />
        <Route path="/monitor" element={<DeviceMonitor />} />
        <Route path="/chat" element={<AIChat />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/overview" element={<ProjectOverview />} />
        <Route path="/wiring" element={<HardwareWiring />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </DashboardLayout>
  );
}

export default function App() {
  return (
    <ChittiProvider>
      <BrowserRouter>
        <StartupIntro />
        <Routes>
          <Route path="/presentation" element={<PresentationEngine />} />
          <Route path="/*" element={<DashboardRoutes />} />
        </Routes>
      </BrowserRouter>
    </ChittiProvider>
  );
}
