import { Link } from 'react-router-dom';
import { Page } from '../components/ui';
import { LegalDoc, PRIVACY, TERMS } from '../legal/content';

/** The privacy notice or the terms. Readable before signing in, so it is linked from the sign-in screen too. */
export function LegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const doc: LegalDoc = kind === 'privacy' ? PRIVACY : TERMS;
  const other = kind === 'privacy' ? { to: '/terms', label: TERMS.title } : { to: '/privacy', label: PRIVACY.title };
  return (
    <Page title={doc.title} back={window.history.length > 1 ? true : '/children'}>
      <article className="flex flex-col gap-5 pb-10 text-[16px] leading-7 text-ink-2">
        <p className="text-[14px] text-ink-3">最後更新：{doc.updated}</p>
        <p>{doc.intro}</p>
        {doc.sections.map((s) => (
          <section key={s.title} className="flex flex-col gap-2">
            <h2 className="text-[18px] text-ink font-heavy">{s.title}</h2>
            {s.body.map((p) => <p key={p}>{p}</p>)}
            {s.list && <ul className="list-disc pl-5 flex flex-col gap-1.5">{s.list.map((li) => <li key={li}>{li}</li>)}</ul>}
          </section>
        ))}
        <p className="pt-2 border-t border-rule"><Link to={other.to} className="text-accent font-heavy">{other.label}</Link></p>
      </article>
    </Page>
  );
}
