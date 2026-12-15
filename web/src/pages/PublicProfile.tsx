import { useParams, Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { badgeArt, date, type PublicProfileDto } from '../lib/format';
import {
  Avatar,
  EmptyState,
  Eyebrow,
  Loading,
  Markdown,
  PageHeading,
  PageTitle,
  Pill,
  QueryState,
} from '../components/ui';

export function PublicProfile() {
  const { handle = '' } = useParams();
  const query = useQuery({
    queryKey: ['public-profile', handle],
    queryFn: () => api<PublicProfileDto>(`/u/${encodeURIComponent(handle)}`),
  });
  return (
    <div className="page-shell">
      <PageTitle>{query.data?.name ?? 'Public profile'}</PageTitle>
      <PageHeading
        eyebrow="Academy learning record"
        title={
          <>
            Ideas, put <em>into practice.</em>
          </>
        }
        description="A voluntary public record of learning achievements. Private account information stays private."
      />
      {query.isPending ? (
        <Loading label="Loading the public learning record…" rows={4} />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <>
            <div className="program-detail-hero">
              <Avatar name={query.data.name} size={75} />
              <div className="program-detail-copy">
                <Eyebrow>Academy learner</Eyebrow>
                <h1>{query.data.name}</h1>
                <p className="hero-lede">
                  @{query.data.handle}
                  <br />
                  {query.data.badges.length} badges · {query.data.certificates.length} public credentials
                </p>
              </div>
            </div>
            <section className="content-section">
              <h2>Verified credentials.</h2>
              <p className="muted">Verify the current registry status of each issued certificate.</p>
              <div className="certificate-grid">
                {query.data.certificates.length ? (
                  query.data.certificates.map((cert) => (
                    <article className="certificate-card" key={cert.serial}>
                      <span className="certificate-symbol" aria-hidden="true">
                        ✦
                      </span>
                      <Pill tone="lime">Academy credential</Pill>
                      <h3>{cert.title}</h3>
                      <p>Issued {date(cert.issuedAt)}</p>
                      <small className="serial">{cert.serial}</small>
                      <div className="certificate-actions">
                        <Link className="button button-outline button-small" to={`/verify/${cert.serial}`}>
                          Verify credential ↗
                        </Link>
                      </div>
                    </article>
                  ))
                ) : (
                  <EmptyState icon="✦" title="No public credentials yet." />
                )}
              </div>
            </section>
            <section className="content-section">
              <div className="panel-title">
                <h2>Badge collection.</h2>
              </div>
              <div className="badge-grid">
                {query.data.badges.length ? (
                  query.data.badges.map((badge) => (
                    <article className="badge-card earned" key={badge.id}>
                      <span className="badge-art" aria-hidden="true">
                        {badgeArt(badge)}
                      </span>
                      <Pill tone="lime">Earned</Pill>
                      <h3>{badge.name}</h3>
                      <Markdown content={badge.descriptionMd} />
                      <small>Earned {date(badge.earnedAt)}</small>
                    </article>
                  ))
                ) : (
                  <div className="span-all">
                    <EmptyState icon="☆" title="The learning record is just getting started." />
                  </div>
                )}
              </div>
            </section>
            <div className="application-note">
              <span aria-hidden="true">⌗</span>
              <p>
                This public record was shared by the learner. Academy credentials recognise learning outcomes;
                they are not accredited qualifications. <Link to="/verify">Verify a credential serial →</Link>
              </p>
            </div>
          </>
        )
      )}
    </div>
  );
}
