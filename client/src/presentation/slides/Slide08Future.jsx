import { Heart, Rocket, Users } from 'lucide-react';
import { TEAM_INFO } from '../data/presentationContent';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const ROADMAP = [
  'Reliable two-way physical hardware synchronization',
  'Online calendar and custom reminder sync to CHITTI',
  'Gemini-powered AI conversations',
  'Voice input through a mobile phone',
  'Voice output through a connected Bluetooth speaker',
  'More natural, context-aware interactions',
  'Online personalization and saved memory',
  'An advanced Alexa-style voice-enabled desktop companion (planned)'
];

export default function Slide08Future() {
  return (
    <div className="space-y-4">
      <div>
        <span className="inline-block rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
          08 • Future Vision &amp; Conclusion
        </span>
        <h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">
          The Future of CHITTI
        </h2>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Animated Roadmap */}
        <div className="chitti-glass rounded-3xl p-4 sm:p-5 lg:col-span-7">
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">
            <Rocket className="h-4 w-4" />
            <span>Planned Future Capabilities</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ROADMAP.map((item, idx) => (
              <div
                key={item}
                className="pres-stagger flex items-start gap-2.5 rounded-2xl border border-slate-800/80 bg-[#070c1b] p-2.5 text-xs text-slate-200"
                style={{ animationDelay: `${idx * 75}ms` }}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#5e72eb]/30 font-mono text-[10px] font-bold text-[#b9c5ff]">
                  {idx + 1}
                </span>
                <span className="min-w-0 break-words">{item}</span>
              </div>
            ))}
          </div>

          <blockquote className="mt-4 rounded-2xl border border-[#8b9dff]/30 bg-[#101936]/75 p-3.5 text-xs italic leading-relaxed text-[#dce4ff] sm:text-sm">
            &ldquo;CHITTI aims to become a smart, friendly desktop companion that can communicate, respond, remind, and interact naturally.&rdquo;
          </blockquote>
        </div>

        {/* Closing Eyes + Heartbeat + Team 2.0 */}
        <div className="chitti-glass flex flex-col items-center rounded-3xl p-5 text-center lg:col-span-5">
          <div className="w-full max-w-[230px]">
            <PresentationRobotEyes emotion="LOVE" />
          </div>

          <div className="mt-3 flex items-center gap-2 text-2xl font-extrabold tracking-wide text-white drop-shadow-[0_0_20px_rgba(139,157,255,0.5)]">
            <Heart className="pres-heartbeat h-6 w-6 fill-pink-400 text-pink-400" />
            <span>Thank You!</span>
          </div>
          <p className="mt-1 text-sm font-medium text-[#b9c5ff]">Any Questions?</p>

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
