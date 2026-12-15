/**
 * "Releases / Patch Notes" tab (LoL Patch Notes style): clearly presents the features
 * and changes of each release in Greek & English, auto-opening once after an update.
 */
import { Fragment, useEffect, useState } from 'react';
import { CirclePlay, Database, GraduationCap, Monitor, Radio, Sparkles, Star, Target, Users, type LucideIcon } from 'lucide-react';
import {
  RELEASE_NOTES,
  findReleaseNote,
  latestReleaseVersion,
  notesSince,
  shouldAutoShowReleaseNotes,
  type Localized,
  type NoteCategory,
  type NoteKind,
  type ReleaseNote,
} from '../../core/releaseNotes.ts';
import { L, language } from '../i18n.ts';
import { OPEN_KEY, useApp } from '../store.ts';
import { setUiLater } from '../tactics/store.ts';
import { openLink, useAppInfo } from './About.tsx';
import type { GuideState } from './Guide.tsx';
import './releaseNotes.css';

const t = (x: Localized) => (language() === 'el' ? x.el : x.en);

const CATEGORY_ICON: Record<NoteCategory, LucideIcon> = {
  share: Radio,
  social: Users,
  db: Database,
  prep: Target,
  training: GraduationCap,
  app: Monitor,
};

const KIND_LABEL: Record<NoteKind, Localized> = {
  new: { el: 'Νέο', en: 'New' },
  improved: { el: 'Βελτίωση', en: 'Improved' },
  fix: { el: 'Διόρθωση', en: 'Fix' },
};

/** Tab auto-opened after an update: the previous version the user had seen (null: unknown). */
let upgradedFrom: string | null | undefined;

export function ReleaseNotesWindow({ active }: { active: boolean }) {
  const info = useAppInfo();
  const seen = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.releaseNotesSeen as string | undefined);
  const [selected, setSelected] = useState(() => findReleaseNote(info?.version).version);

  // as soon as the tab opens, mark the current version as read (clears the badge dot)
  useEffect(() => {
    if (!active || !info?.version) return;
    const current = info.version.split('-')[0] || latestReleaseVersion();
    if (seen !== current) setUiLater({ releaseNotesSeen: current });
  }, [active, info?.version, seen]);

  const note = findReleaseNote(selected);
  // after an update, show intermediate unseen versions below the current one (from 3.1: also 3.2.0)
  const older = upgradedFrom !== undefined && note.version === findReleaseNote(info?.version).version ? notesSince(note.version, upgradedFrom) : [];

  return (
    <div className="kb-wrap">
      <div className="kb-page rn-page">
        <div className="rn-hero">
          <img className="rn-logo" src="/icon.png?v=3.0.0" alt="" />
          <div className="rn-hero-text">
            <div className="rn-hero-top">
              <span className="rn-ver">
                <Sparkles size={11} aria-hidden />
                Patch {note.version}
              </span>
              <span className="rn-date">{t(note.date)}</span>
            </div>
            <h1 className="rn-headline">{t(note.headline)}</h1>
            <p className="rn-sub">{t(note.subtitle)}</p>
          </div>
        </div>

        {RELEASE_NOTES.length > 1 && (
          <div className="rn-versions" role="tablist" aria-label={L('Εκδόσεις', 'Versions')}>
            {RELEASE_NOTES.map((r) => (
              <button
                key={r.version}
                type="button"
                role="tab"
                aria-selected={r.version === note.version}
                className={`rn-vbtn${r.version === note.version ? ' on' : ''}`}
                onClick={() => setSelected(r.version)}
              >
                v{r.version}
              </button>
            ))}
          </div>
        )}

        <NoteBody note={note} />

        {older.map((o) => (
          <Fragment key={o.version}>
            <div className="rn-older-h">
              <div className="rn-hero-top">
                <span className="rn-ver">
                  <Sparkles size={11} aria-hidden />
                  Patch {o.version}
                </span>
                <span className="rn-date">{t(o.date)}</span>
              </div>
              <h2 className="rn-headline">{t(o.headline)}</h2>
              <p className="rn-sub">{t(o.subtitle)}</p>
            </div>
            <NoteBody note={o} />
          </Fragment>
        ))}

        <footer className="rn-foot-bar">
          Ruru Chess v{note.version} · {L('Δωρεάν & ανοιχτού κώδικα — χωρίς διαφημίσεις ή τηλεμετρία', 'Free & open-source — no ads or telemetry')}
        </footer>
      </div>
    </div>
  );
}

/** Developer note, highlights, and sections of a release. */
function NoteBody({ note }: { note: ReleaseNote }) {
  const info = useAppInfo();
  return (
    <>
      {note.devNote && note.devNote.length > 0 && (
        <section className="kb-card rn-dev">
          <h2 className="rn-dev-h">{L('Λίγα λόγια από μένα', 'A few words from me')}</h2>
          {note.devNote.map((p, idx) => (
            <p key={idx}>{t(p)}</p>
          ))}
          {(info?.links.repo || info?.links.youtube) && (
            <div className="rn-dev-links">
              {info.links.repo && (
                <button className="kb-btn sm" onClick={() => void openLink(info.links.repo!)}>
                  <Star size={14} aria-hidden /> {L('Αστεράκι στο GitHub', 'Star on GitHub')}
                </button>
              )}
              {info.links.youtube && (
                <button className="kb-btn ghost sm" onClick={() => void openLink(info.links.youtube!)}>
                  <CirclePlay size={14} aria-hidden /> {L('Κανάλι YouTube', 'YouTube channel')}
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {note.highlights.length > 0 && (
        <div className="rn-highlights">
          {note.highlights.map((h, idx) => {
            const Icon = CATEGORY_ICON[h.icon];
            return (
              <div key={idx} className="rn-hi">
                <span className="rn-hi-ic" aria-hidden>
                  <Icon size={18} />
                </span>
                <div className="rn-hi-body">
                  <b>{t(h.title)}</b>
                  <span>{t(h.desc)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="rn-sections">
        {note.sections.map((sec, sIdx) => {
          const Icon = CATEGORY_ICON[sec.category];
          return (
            <section key={`${sec.category}-${sIdx}`} className="kb-card rn-sec-card">
              <h2 className="rn-sec-h">
                <Icon size={17} className="rn-sec-ic" aria-hidden />
                {t(sec.title)}
              </h2>
              <ul className="rn-list">
                {sec.items.map((item, idx) => (
                  <li key={idx} className="rn-item">
                    <span className={`rn-tag is-${item.kind}`}>{t(KIND_LABEL[item.kind])}</span>
                    <div className="rn-item-body">
                      <b>
                        {t(item.title)}
                        {item.fromUsers && <span className="rn-from">{L('Από τα σχόλιά σας', 'From your feedback')}</span>}
                      </b>
                      <p>{t(item.desc)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

/**
 * Whether there is an unread new release (for the badge dot on the "Releases / Patch Notes" tab).
 */
export function useUnseenReleaseNotes(): boolean {
  const settings = useApp((s) => s.settings);
  const info = useAppInfo();
  if (!settings || !info?.version || OPEN_KEY) return false;
  const ui = (settings.ui ?? {}) as Record<string, unknown>;
  if (ui.releaseNotesOff === true) return false;
  const seen = typeof ui.releaseNotesSeen === 'string' ? ui.releaseNotesSeen : undefined;
  const current = info.version.split('-')[0] || latestReleaseVersion();
  return Boolean(current && seen !== current);
}

/**
 * Checks once on main window startup whether the user updated to a new version
 * and auto-opens the Patch Notes tab once.
 */
export function useReleaseNotesAutoOpen(onOpen: () => void): void {
  const settings = useApp((s) => s.settings);
  const info = useAppInfo();
  useEffect(() => {
    if (!settings || !info?.version) return;
    const ui = (settings.ui ?? {}) as Record<string, unknown>;
    const seen = typeof ui.releaseNotesSeen === 'string' ? ui.releaseNotesSeen : undefined;
    const off = ui.releaseNotesOff === true;
    const guide = ui.guide as GuideState | undefined;
    const guideWelcomeDone = Boolean(guide?.off || guide?.seen?.includes('welcome'));
    const current = info.version.split('-')[0] || latestReleaseVersion();

    if (shouldAutoShowReleaseNotes({ appVersion: info.version, seenVersion: seen, isPopup: Boolean(OPEN_KEY), off, guideWelcomeDone })) {
      upgradedFrom = seen ?? null;
      setUiLater({ releaseNotesSeen: current });
      onOpen();
    } else if (!seen && !OPEN_KEY && !off && !guideWelcomeDone) {
      setUiLater({ releaseNotesSeen: current });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(settings), info?.version]);
}
