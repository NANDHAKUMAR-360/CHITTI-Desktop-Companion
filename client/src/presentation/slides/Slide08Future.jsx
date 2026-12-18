import { Cpu, Database, Heart, Mic, Rocket, ShieldCheck, Users } from 'lucide-react';
import { TEAM_INFO } from '../data/presentationContent';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const FUTURE_SCOPE = [
  {
    icon: ShieldCheck,
    title: 'Direct Secure ESP32 Cloud HTTPS',
    detail: 'Upgrade ESP32 sync from local LAN HTTP (:5000) to direct TLS/HTTPS requests to the deployed Render cloud backend.'
  },
  {
    icon: Mic,
    title: 'Onboard Microphone & Speaker',
    detail: 'Add I2S microphone and speaker hardware directly to ESP32-S3 for standalone desk voice conversations and audio replies.'
  },
  {
    icon: Database,
    title: 'Activate Companion Memories',
    detail: 'Enable prepared 004_companion_memories.sql with user-managed curated memory CRUD for long-term personalization.'
  },
  {
    icon: Cpu,
    title: 'Expanded Autonomous Personalization',
    detail: 'Introduce adaptive routines, remote firmware config toggles (NET_CMD_SET_CONFIG), and active battery divider telemetry.'
  }
];

export default function Slide08Future() {
  return (
    <div className="space-y-4">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
          <Rocket className="h-3.5 w-3.5" />
          10 • Conclusion &amp; Future Scope
        </span>
        <h2 className="mt-1.5 text-2xl font-bold text-white sm:text-4xl">
          Conclusion &amp; Next Evolution of CHITTI
        </h2>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Conclusion + Future Scope */}
        <div className="space-y-3 lg:col-span-7">
          <div className="pres-blur-in chitti-glass rounded-3xl border-[#8b9dff]/30 p-4 sm:p-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">
              Project Conclusion
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-200 sm:text-sm">
              <strong>CHITTI – The Desktop Companion with AI</strong> combines embedded systems (XIAO ESP32-S3, SH1106 OLED, MPU6050, D10 Touch), conversational AI (Gemini 2.5 Flash), cloud infrastructure (Supabase, Render, Vercel), and interactive web engineering into a responsive, verifiable smart desktop companion.
            </p>
          </div>

          <div className="chitti-glass rounded-3xl p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">
              <Rocket className="h-4 w-4" />
              <span>Future Enhancements</span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {FUTURE_SCOPE.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="pres-blur-in pres-card-hover rounded-2xl border border-slate-800/85 bg-[#070c1b] p-3"
                    style={{ animationDelay: `${120 + idx * 80}ms` }}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-[#8b9dff]" />
                      <span>{item.title}</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{item.detail}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Closing Heartfelt Thank You + Team 2.0 */}
        <div className="chitti-glass flex flex-col items-center rounded-3xl p-5 text-center lg:col-span-5">
          <div className="pres-float w-full max-w-[235px]">
            <PresentationRobotEyes emotion="LOVE" />
          </div>

          <div className="mt-3 flex items-center gap-2 text-2xl font-extrabold tracking-wide text-white drop-shadow-[0_0_20px_rgba(139,157,255,0.5)]">
            <Heart className="pres-heartbeat h-6 w-6 fill-pink-400 text-pink-400" />
            <span>Thank You!</span>
          </div>
          <p className="mt-1 text-sm font-medium text-[#b9c5ff]">
            Questions &amp; Live Demonstration Welcome
          </p>

          <div className="mt-4 w-full rounded-2xl border border-[#8b9dff]/25 bg-[#070c1c]/90 p-3.5">
            <div className="mb-2 flex items-center justify-center gap-2 text-xs font-bold text-white">
              <Users className="h-3.5 w-3.5 text-[#8b9dff]" />
              <span>Team {TEAM_INFO.teamName}</span>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {TEAM_INFO.members.map((member) => (
                <span
                  key={member}
                  className="rounded-lg border border-slate-800 bg-[#0d152d] px-2.5 py-1 text-[11px] font-medium text-slate-200"
                >
                  {member}
                </span>
              ))}
            </div>
            <div className="mt-2.5 text-[11px] font-semibold text-[#a8b6ff]">
              {TEAM_INFO.yearAndSection} • {TEAM_INFO.department}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
