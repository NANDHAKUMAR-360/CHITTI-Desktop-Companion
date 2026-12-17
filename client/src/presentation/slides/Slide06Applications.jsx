import { BookOpen, Clock, CloudSun, Droplets, Hand, HeartHandshake, Moon, Sparkles } from 'lucide-react';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const USE_CASES = [
  { icon: BookOpen, text: 'A playful companion on a student study desk' },
  { icon: Clock, text: 'A visual desk clock and live weather assistant' },
  { icon: Droplets, text: 'A friendly reminder for simple daily habits' },
  { icon: Sparkles, text: 'An interactive learning project for students' },
  { icon: Hand, text: 'A customizable desktop gadget with web control' },
  { icon: Sparkles, text: 'A physical body ready for future voice-based AI' }
];

const EXAMPLES = [
  { title: 'Study Desk', text: 'A student sits at a study desk. CHITTI displays its animated eyes and local time.' },
  { title: 'Quick Tap', text: 'A user taps CHITTI. Its expression changes based on the programmed touch action.' },
  { title: 'Night Mode', text: 'Late at night, CHITTI switches into sleepy mode and dims the screen.' },
  { title: 'Water Habit', text: 'A gentle water drinking reminder appears to encourage a healthy daily habit.' }
];

export default function Slide06Applications() {
  return (
    <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
      <div className="min-w-0 space-y-4 lg:col-span-7">
        <div>
          <span className="inline-block rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
            06 • Everyday Interaction
          </span>
          <h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">
            A Friendly Companion for Everyday Life
          </h2>
          <p className="mt-1.5 text-xs text-slate-300 sm:text-sm">
            CHITTI makes everyday desktop technology feel more interactive, approachable, and helpful.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {USE_CASES.map((u, idx) => {
            const Icon = u.icon;
            return (
              <div
                key={u.text}
                className="pres-stagger chitti-glass flex items-center gap-2.5 rounded-2xl p-2.5"
                style={{ animationDelay: `${idx * 75}ms` }}
              >
                <Icon className="h-4 w-4 shrink-0 text-[#8b9dff]" />
                <span className="min-w-0 text-xs font-medium text-slate-100 break-words">{u.text}</span>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {EXAMPLES.map((ex) => (
            <div key={ex.title} className="rounded-2xl border border-slate-800/90 bg-[#070c1b] p-3">
              <div className="text-xs font-bold text-[#a8b6ff]">{ex.title}</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">{ex.text}</p>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#080e1f] p-3 text-xs text-slate-300">
          <div className="flex items-start gap-2">
            <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0 text-[#8b9dff]" />
            <span>
              CHITTI is built to make technology feel friendlier on your desk — it does not replace human relationships, healthcare, or professional assistance.
            </span>
          </div>
        </div>
      </div>

      {/* Animated Desk Environment */}
      <div className="chitti-glass flex flex-col items-center rounded-3xl p-5 sm:p-6 lg:col-span-5">
        <div className="mb-3 flex w-full items-center justify-between text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5 text-sky-300">
            <Droplets className="h-3.5 w-3.5" /> Drink Water
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-300">
            <CloudSun className="h-3.5 w-3.5" /> Weather Ready
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#b9c5ff]">
            <Moon className="h-3.5 w-3.5" /> Night Sleep
          </span>
        </div>

        <div className="pres-float w-full max-w-[300px]">
          <PresentationRobotEyes emotion="LOVE" />
        </div>

        <div className="mt-4 w-full border-t-2 border-[#8b9dff]/30 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="rounded-lg border border-slate-800 bg-[#060a15] px-2.5 py-1">Study Desk</span>
            <span className="rounded-lg border border-slate-800 bg-[#060a15] px-2.5 py-1 text-[#b9c5ff]">
              &ldquo;Drink water!&rdquo;
            </span>
            <span className="rounded-lg border border-slate-800 bg-[#060a15] px-2.5 py-1">Synced Clock</span>
          </div>
        </div>
      </div>
    </div>
  );
}
