// SPDX-License-Identifier: AGPL-3.0-or-later
import { db } from './db';
import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  criteria,
  open,
  seal,
  newCode,
  type Contribution,
  type Exchange,
  type Rubric,
} from './classroom-files';
import type { Annotation } from './model';

interface Reading {
  id: string;
  name: string;
  url: string;
  prompt: string;
  annotations: Contribution[];
}
interface Member {
  id: string;
  code: string;
  role: 'teacher' | 'student';
  assignment: Exchange;
  work?: Exchange;
  feedback?: Exchange;
}
const store = {
  readings: db.table<Reading>('readings'),
  members: db.table<Member>('members'),
  drafts: db.table<{ id: string; comments: Record<string, string> }>('drafts'),
};

function shareable(row: Annotation) {
  return !row.private && row.pin === undefined && !row.sticky;
}
function observations(rows: Annotation[], url: string) {
  return rows
    .filter((row) => row.url === url && shareable(row) && (row.note || row.anchor))
    .map((row) => ({
      id: row.id,
      quote: row.anchor?.quote.exact ?? '',
      note: row.note,
    }));
}

function Contributions({ items }: { items: Contribution[] }) {
  return (
    <>
      {items.map((item) => (
        <div key={item.id}>
          {item.quote && <blockquote>{item.quote}</blockquote>}
          {item.note && <p>{item.note}</p>}
          {item.feedback && (
            <p>
              <strong>Feedback</strong> <span>{item.feedback}</span>
            </p>
          )}
        </div>
      ))}
    </>
  );
}

function MemberView({
  member,
  rows,
  publish,
}: {
  member: Member;
  rows: Annotation[];
  publish: (packet: Exchange) => Promise<void>;
}) {
  const { assignment, role, work, feedback } = member;
  const own = observations(rows, assignment.url);
  const [rubric, setRubric] = useState<Rubric>(
    work?.rubric ?? { Credible: 0, Relevant: 0, Current: 0, reason: '' },
  );
  const [comments, setComments] = useState<Record<string, string>>(
    Object.fromEntries(feedback?.annotations.map((item) => [item.id, item.feedback ?? '']) ?? []),
  );
  const [excluded, setExcluded] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const draftId = member.id + '-' + (work?.sequence ?? 0);
  useEffect(() => {
    let live = true;
    if (role === 'teacher')
      void store.drafts
        .get(draftId)
        .then((result) => {
          if (live && result) setComments(result.comments);
        })
        .catch(() => setSaved('Draft unavailable.'));
    return () => {
      live = false;
    };
  }, [draftId, role]);
  function changeComment(id: string, value: string) {
    const changed = { ...comments, [id]: value };
    setComments(changed);
    setSaved('Saving…');
    void store.drafts.put({ id: draftId, comments: changed }).then(
      () => setSaved('Saved'),
      () => setSaved('Save failed.'),
    );
  }
  const sequence = Math.max(work?.sequence ?? 1, feedback?.sequence ?? 1) + 1;
  return (
    <div>
      <h3>
        {assignment.name} · {assignment.display}
      </h3>
      <a href={assignment.url} target="_blank" rel="noreferrer">
        {assignment.url}
      </a>
      <p>{assignment.prompt}</p>
      <Contributions items={assignment.annotations} />
      {role === 'teacher' ? (
        <>
          <div class="controls">
            <label>
              Join code <input readOnly value={member.code} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <button onClick={() => publish(assignment)}>Download assignment</button>
          </div>
          {work && (
            <>
              <h4>{work.display}</h4>
              <p>{criteria.map((name) => name + ' ' + work.rubric![name] + '/3').join(' · ')}</p>
              <p>{work.rubric?.reason}</p>
              {work.annotations.map((item, index) => (
                <div key={item.id}>
                  <Contributions items={[item]} />
                  <textarea
                    placeholder="Feedback"
                    aria-label={'Feedback ' + (index + 1)}
                    value={comments[item.id] ?? ''}
                    onInput={(e) => changeComment(item.id, e.currentTarget.value)}
                  />
                </div>
              ))}
              <output role="status">{saved}</output>
              <button
                onClick={() =>
                  publish({
                    ...work,
                    kind: 'feedback',
                    sequence,
                    annotations: work.annotations.map((item) => ({ ...item, feedback: comments[item.id] })),
                  })
                }
              >
                Return feedback
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <h4>My annotations</h4>
          {own.map((item) => (
            <div key={item.id}>
              <label>
                <input
                  type="checkbox"
                  checked={!excluded.includes(item.id)}
                  onChange={(e) =>
                    setExcluded(
                      e.currentTarget.checked
                        ? excluded.filter((id) => id !== item.id)
                        : [...excluded, item.id],
                    )
                  }
                />{' '}
                Include
              </label>
              <Contributions items={[item]} />
            </div>
          ))}
          {criteria.map((name) => (
            <div class="controls" role="radiogroup" aria-label={name} key={name}>
              <span>{name}</span>
              {[1, 2, 3].map((score) => (
                <label
                  key={score}
                  style={{
                    display: 'inline-grid',
                    minWidth: '44px',
                    minHeight: '44px',
                    placeItems: 'center',
                  }}
                >
                  <input
                    aria-label={name + ' ' + score}
                    type="radio"
                    name={name}
                    checked={rubric[name] === score}
                    onChange={() => setRubric({ ...rubric, [name]: score })}
                  />
                </label>
              ))}
            </div>
          ))}
          <div class="controls">
            <input
              placeholder="Reason"
              aria-label="Reason"
              value={rubric.reason}
              onInput={(event) => setRubric({ ...rubric, reason: event.currentTarget.value })}
            />
            <button
              disabled={
                !rubric.reason.trim() ||
                !criteria.every((name) => rubric[name]) ||
                !own.some((item) => !excluded.includes(item.id))
              }
              onClick={() =>
                publish({
                  ...assignment,
                  sequence,
                  kind: 'work',
                  rubric,
                  annotations: own.filter((item) => !excluded.includes(item.id)),
                })
              }
            >
              Submit work
            </button>
          </div>
          {feedback && (
            <>
              <h4>Review</h4>
              <Contributions items={feedback.annotations} />
            </>
          )}
        </>
      )}
    </div>
  );
}

export function Classroom({ rows }: { rows: Annotation[] }) {
  const [readings, setReadings] = useState<Reading[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [active, setActive] = useState('');
  const [classId, setClassId] = useState('');
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [url, setUrl] = useState('');
  const [display, setDisplay] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false);
  const reading = readings.find((item) => item.id === classId);
  const member = members.find((item) => item.id === active);
  const sources = useMemo(
    () => [...new Map(rows.filter(shareable).map((row) => [row.url, row.title])).entries()],
    [rows],
  );
  const fail = (e: unknown) => {
    setError(e instanceof Error ? e.message : 'Classroom unavailable.');
    setNotice('');
  };
  useEffect(() => {
    void Promise.all([store.readings.toArray(), store.members.toArray()]).then(([tasks, students]) => {
      const readings = tasks.filter(task => typeof task.name === 'string' && Array.isArray(task.annotations));
      const members = students.filter(student => student.assignment && Array.isArray(student.assignment.annotations));
      if (readings.length !== tasks.length || members.length !== students.length)
        setError('Some older class records could not be opened. The originals are still saved.');
      setReadings(readings);
      setMembers(members);
      setClassId(readings[0]?.id ?? '');
      setActive(members[0]?.id ?? '');
    }, fail);
  }, []);
  async function create() {
    const task = { id: crypto.randomUUID(), name, url, prompt, annotations: observations(rows, url) };
    await store.readings.add(task);
    setReadings([...readings, task]);
    setClassId(task.id);
    setActive('');
    setCreating(false);
    setName('');
    setPrompt('');
    setUrl('');
  }
  async function update(next: Member) {
    await store.members.put(next);
    setMembers((list) => [next, ...list.filter((item) => item.id !== next.id)]);
    setActive(next.id);
    setError('');
    setCreating(false);
  }
  async function invite() {
    if (!reading) return;
    const id = crypto.randomUUID();
    const assignment: Exchange = { ...reading, id, kind: 'assignment', display, sequence: 1 };
    await update({ id, assignment, role: 'teacher', code: newCode() });
    setDisplay('');
  }
  async function receive(file: File) {
    setNotice('');
    const envelope = JSON.parse(await file.text());
    const existing = members.find((item) => item.id === envelope.id);
    const secret = existing?.code ?? code.trim();
    let packet: Exchange;
    try {
      packet = await open(envelope, secret);
    } catch {
      throw new Error('Check the class file and student code.');
    }
    if (!existing) {
      if (packet.kind !== 'assignment') throw new Error('Open the original assignment first.');
      await update({ id: packet.id, role: 'student', code: secret, assignment: packet });
      setCode('');
    } else {
      const expected = existing.role === 'teacher' ? 'work' : 'feedback';
      if (
        packet.kind !== expected ||
        packet.url !== existing.assignment.url ||
        packet.display !== existing.assignment.display
      )
        throw new Error('Different assignment.');
      if (packet.sequence <= Math.max(existing.work?.sequence ?? 1, existing.feedback?.sequence ?? 1))
        throw new Error('This version is already saved or out of date.');
      await update({ ...existing, [expected]: packet });
    }
    setNotice('Opened');
  }
  async function publish(packet: Exchange) {
    if (!member) return;
    try {
      // A saved assignment can predate a local privacy change.
      const excluded = new Set(rows.filter((row) => !shareable(row)).map((row) => row.id));
      const payload = await seal(
        {
          ...packet,
          annotations: packet.annotations.filter((item) => !excluded.has(item.id)),
        },
        member.code,
      );
      if (packet.kind !== 'assignment') await update({ ...member, [packet.kind]: packet });
      const anchor = document.createElement('a');
      anchor.download = packet.kind + '-' + member.id.slice(0, 8) + '.gari-class';
      anchor.href = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: 'application/json' }));
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
      setNotice('Downloaded');
    } catch (error) {
      fail(error);
    }
  }
  return (
    <details>
      <summary>Classroom</summary>
      <section
        aria-label="Classroom"
        style={{ display: 'grid', gap: 16, minWidth: 0, overflowWrap: 'anywhere' }}
      >
        <div class="controls">
          <input
            aria-label="Student code"
            placeholder="Student code"
            value={code}
            onInput={(e) => setCode(e.currentTarget.value)}
          />
          <label>
            Class file{' '}
            <input
              type="file"
              accept=".gari-class"
              style={{ maxWidth: '100%' }}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (file) void receive(file).catch(fail);
              }}
            />
          </label>
          {members.length > 0 && (
            <select
              aria-label="Participants"
              value={active}
              onChange={(e) => setActive(e.currentTarget.value)}
            >
              {members.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.assignment.name} · {item.assignment.display}
                </option>
              ))}
            </select>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {notice && <output>{notice}</output>}
        {creating || (!readings.length && !members.length) ? (
          <>
            <div class="controls">
              <input
                aria-label="Class name"
                placeholder="Class name"
                value={name}
                onInput={(e) => setName(e.currentTarget.value)}
              />
              <select
                aria-label="Assigned reading"
                value={url}
                onChange={(e) => setUrl(e.currentTarget.value)}
              >
                <option value="">Reading</option>
                {sources.map(([link, title]) => (
                  <option key={link} value={link}>
                    {title}
                  </option>
                ))}
              </select>
              <input
                aria-label="Reading prompt"
                placeholder="Reading prompt"
                value={prompt}
                onInput={(e) => setPrompt(e.currentTarget.value)}
              />
              <button disabled={!name.trim() || !prompt.trim() || !url} onClick={() => create().catch(fail)}>
                Create class
              </button>
            </div>
            {url && (
              <div>
                <h4>Shared with students</h4>
                <Contributions items={observations(rows, url)} />
              </div>
            )}
          </>
        ) : (
          <button onClick={() => setCreating(true)}>New class</button>
        )}
        {reading && (
          <div class="controls">
            <select
              aria-label="My classes"
              value={classId}
              onChange={(e) => setClassId(e.currentTarget.value)}
            >
              {readings.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Student display name"
              placeholder="Display name"
              value={display}
              onInput={(e) => setDisplay(e.currentTarget.value)}
            />
            <button disabled={!display.trim()} onClick={() => invite().catch(fail)}>
              Add student
            </button>
          </div>
        )}
        {member && <MemberView key={member.id} member={member} rows={rows} publish={publish} />}
      </section>
    </details>
  );
}
