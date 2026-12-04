// Telaffuz kampı: ses seç (en çok zorlandığın önce) → ağız ipucu + karşılaştırmalı dinleme →
// 6 kelime + 2 cümle: dinle, söyle, telaffuz değerlendirmesi → özet.
import { useEffect, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import TalkButton from '../components/TalkButton';
import { workerConfigured } from '../lib/api';
import { getSettings, type Settings } from '../lib/db';
import { containsTarget } from '../lib/match';
import { checkPronunciation, type PronProblem } from '../lib/pronounce';
import { campGroups, campItems, saveCamp, type CampGroup } from '../lib/pronCamp';
import { speak, stopSpeaking, type HeardResult } from '../lib/voice';
import { Feedback } from './steps';

type Res = { text: string; ok: boolean };
type Check = { ok: boolean; score: number | null; problems: PronProblem[]; heard: string };

export default function PronCamp({ onExit }: { onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [groups, setGroups] = useState<CampGroup[] | null>(null);
  const [online, setOnline] = useState(true);
  const [group, setGroup] = useState<CampGroup | null>(null);
  const [items, setItems] = useState<string[]>([]);
  const [i, setI] = useState(-1); // -1: ipucu ekranı
  const [results, setResults] = useState<Res[]>([]);
  const [check, setCheck] = useState<Check | 'busy' | null>(null);
  const [tries, setTries] = useState(0);

  const load = async () => setGroups(await campGroups());
  useEffect(() => {
    void (async () => {
      setSettings(await getSettings());
      setOnline(await workerConfigured());
      await load();
    })();
    return () => stopSpeaking();
  }, []);

  if (!settings || !groups) return null;
  const accent = settings.accent;
  const say = (t: string, rate = 0.85) => void speak(t, { accent, rate });

  const top = (
    <div className="topbar">
      <button className="ghost" onClick={onExit} aria-label="Çık">
        <Icon name="close" size={26} />
      </button>
      {group && i >= 0 && i < items.length ? (
        <div className="progress">
          <div style={{ width: `${(i / items.length) * 100}%` }} />
        </div>
      ) : (
        <span className="free-title">Telaffuz kampı</span>
      )}
    </div>
  );

  // ---- Ses seçimi
  if (!group) {
    const anyIssues = groups.some((g) => g.count > 0);
    return (
      <main className="session camp">
        {top}
        <div className="step">
          <Bird mood="talk" size={80} say={anyIssues ? 'En çok zorlandığın sesten başla' : 'Türklerin en çok zorlandığı sesler'} />
          {!online && <p className="bad small center">Telaffuz değerlendirmesi için Ayarlar'da Worker adresi gerekli.</p>}
          <div className="camp-list">
            {groups.map((g, k) => (
              <button
                key={g.sound.key}
                className={`card camp-item${k === 0 ? ' first' : ''}`}
                disabled={!online}
                onClick={() => {
                  setGroup(g);
                  setItems(campItems(g));
                  setI(-1);
                  setResults([]);
                  setCheck(null);
                }}
              >
                <span className="camp-ipa">{g.sound.ipa}</span>
                <span className="camp-meta">
                  <b>{g.sound.title}</b>
                  {g.mine.length > 0 ? <small className="bad">{g.mine.slice(0, 4).join(', ')}</small> : <small className="muted">{g.sound.words.slice(0, 4).join(', ')}</small>}
                </span>
                {g.count > 0 ? <span className="pill small sun">{g.count}×</span> : k === 0 && <span className="pill small mint">başla</span>}
              </button>
            ))}
          </div>
        </div>
      </main>
    );
  }

  const s = group.sound;

  // ---- İpucu
  if (i === -1)
    return (
      <main className="session camp">
        {top}
        <div className="step">
          <div className="camp-hero">
            <span className="camp-ipa big">{s.ipa}</span>
            <b>{s.title}</b>
          </div>
          <div className="card camp-tip">
            <p>👄 {s.tip}</p>
          </div>
          <div className="row center">
            {s.pair.map((w) => (
              <button key={w} className="chip" onClick={() => say(w, 0.7)}>
                <Icon name="speaker" size={18} /> {w}
              </button>
            ))}
          </div>
          <p className="muted small center">İkisini dinle, farkı duy. Sonra {items.length} alıştırma.</p>
          <div className="footer">
            <button className="secondary" onClick={() => setGroup(null)}>
              Geri
            </button>
            <button className="primary go" onClick={() => setI(0)}>
              Başla
            </button>
          </div>
        </div>
      </main>
    );

  // ---- Özet
  if (i >= items.length) {
    const ok = results.filter((r) => r.ok).length;
    return (
      <main className="session camp">
        {top}
        <div className="step">
          <Bird mood={ok >= items.length - 2 ? 'happy' : 'idle'} size={100} say={`${ok}/${items.length} temiz`} />
          <div className="camp-results">
            {results.map((r, k) => (
              <button key={k} className={`chip ${r.ok ? 'ok' : 'miss'}`} onClick={() => say(r.text)}>
                {r.ok ? '✓' : '✗'} {r.text.length > 28 ? r.text.slice(0, 26) + '…' : r.text}
              </button>
            ))}
          </div>
          <div className="footer">
            <button
              className="secondary"
              onClick={async () => {
                await load();
                setGroup(null);
              }}
            >
              Başka ses
            </button>
            <button
              className="primary go"
              onClick={() => {
                setItems(campItems(group, Date.now() + 1));
                setResults([]);
                setI(0);
              }}
            >
              Bir tur daha
            </button>
          </div>
        </div>
      </main>
    );
  }

  // ---- Alıştırma
  const text = items[i];
  const isSentence = text.includes(' ');
  const heard = async (h: HeardResult) => {
    if (!h.transcript.trim() && !h.audio) return;
    setCheck('busy');
    const r = h.audio ? await checkPronunciation(h.audio, text) : null;
    const said = containsTarget(h.transcript, text).ok;
    // Bu sese ait kelimede sorun var mı (cümlede yalnız o kelimeler sayılır)
    const problems = r?.problems ?? [];
    const ok = r ? problems.length === 0 && (r.score === 0 || r.score >= 70) && said : said;
    setCheck({ ok, score: r?.score ?? null, problems, heard: h.transcript });
    setTries((n) => n + 1);
  };
  const next = (ok: boolean) => {
    setResults([...results, { text, ok }]);
    setCheck(null);
    setTries(0);
    if (i + 1 >= items.length) void saveCamp(s.key, [...results, { text, ok }]);
    setI(i + 1);
  };

  return (
    <main className="session camp">
      {top}
      <div className="step">
        <p className="camp-step-ipa">
          {s.ipa} · {isSentence ? 'cümle' : 'kelime'}
        </p>
        <div className={`card camp-target${isSentence ? ' sentence' : ''}`}>
          <span>{text}</span>
        </div>
        <div className="row center">
          <button className="round small soft" aria-label="Dinle" onClick={() => say(text, 0.9)}>
            <Icon name="speaker" size={24} />
          </button>
          <button className="round small soft slow" aria-label="Yavaş dinle" onClick={() => say(text, 0.6)}>
            🐢
          </button>
        </div>
        {check === 'busy' ? (
          <p className="muted small center pron-loading">🎧 Telaffuzun inceleniyor…</p>
        ) : check ? (
          <>
            <Feedback good={check.ok} title={check.ok ? 'Temiz!' : 'Bir daha'}>
              {/* Whisper yanlış telaffuzu düzeltip yazar: duyulan metin yerine puan */}
              {check.score ? <span className="you">🎧 {check.score}/100</span> : !check.ok && <span className="you">duyulan: “{check.heard}”</span>}
            </Feedback>
            {check.problems.slice(0, 2).map((p, k) => (
              <div key={k} className="card pron-item">
                <p>
                  <b>{p.word}</b> <span className="said">sen: {p.heard}</span> → <span className="right">{p.correct}</span> <span className="muted small">{p.ipa}</span>
                </p>
                {p.tipTr && <p className="muted small">{p.tipTr}</p>}
              </div>
            ))}
            <div className="footer">
              {!check.ok && tries < 3 && (
                <button className="secondary" onClick={() => setCheck(null)}>
                  Tekrar dene
                </button>
              )}
              <button className="primary" onClick={() => next(check.ok)}>
                Sonraki
              </button>
            </div>
          </>
        ) : (
          <div className="retell-mic">
            <TalkButton mode={settings.micMode} onResult={(h) => void heard(h)} label="Söyle" />
          </div>
        )}
      </div>
    </main>
  );
}
