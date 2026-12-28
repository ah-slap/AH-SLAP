import { useEffect, useState } from 'react';
import {
  fetchRideContact,
  type ContactPersonDto,
  type RideContactDto,
  type RidePostDto,
} from '../services/ridesReadAndContactApi';

export interface ContactShareModalProps {
  communityId: number;
  post: RidePostDto;
  onClose: () => void;
}

function buildWhatsAppUrl(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  // Convert Israeli local numbers starting with 0 (e.g. 0501234567) to 972501234567
  const normalized = digits.startsWith('0') ? `972${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}`;
}

function ContactPersonCard({
  person,
  roleLabel,
}: {
  person: ContactPersonDto;
  roleLabel: string;
}) {
  const whatsappUrl = person.phone ? buildWhatsAppUrl(person.phone) : null;

  return (
    <div
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: '8px',
        padding: '0.85rem',
        marginBottom: '0.75rem',
        backgroundColor: '#f8fafc',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '0.4rem',
        }}
      >
        <strong>{person.fullName}</strong>
        <span className="status-badge badge-approved">{roleLabel}</span>
      </div>

      <p style={{ margin: '0.25rem 0', fontSize: '0.9rem' }}>
        Email:{' '}
        <a href={`mailto:${person.email}`}>{person.email}</a>
      </p>

      <p style={{ margin: '0.25rem 0 0.6rem', fontSize: '0.9rem' }}>
        Phone: {person.phone ? person.phone : 'No phone provided'}
      </p>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <a href={`mailto:${person.email}`} className="secondary-btn">
          Email
        </a>
        {person.phone && (
          <a href={`tel:${person.phone}`} className="secondary-btn">
            Call
          </a>
        )}
        {whatsappUrl && (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="secondary-btn"
          >
            WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}

export default function ContactShareModal({
  communityId,
  post,
  onClose,
}: ContactShareModalProps) {
  const [contact, setContact] = useState<RideContactDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadContact() {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchRideContact(communityId, post.id);
        if (!cancelled) {
          setContact(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load contact information.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadContact();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [communityId, post.id, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        zIndex: 1000,
      }}
    >
      <div
        className="auth-card"
        style={{
          maxWidth: '480px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          margin: 0,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '0.75rem',
          }}
        >
          <h2 id="contact-modal-title" style={{ margin: 0, fontSize: '1.25rem' }}>
            Exclusive Contact Info
          </h2>
          <button
            type="button"
            className="secondary-btn"
            onClick={onClose}
            aria-label="Close contact dialog"
          >
            Close
          </button>
        </div>

        <p style={{ marginTop: 0, color: '#475569', fontSize: '0.9rem' }}>
          {post.origin} &rarr; {post.destination}
        </p>

        {loading && <p>Loading contact information...</p>}

        {error && (
          <div role="alert" className="error-banner">
            {error}
          </div>
        )}

        {!loading && !error && contact && (
          <div>
            {post.isAuthor ? (
              contact.responders.length === 0 ? (
                <p style={{ color: '#475569' }}>
                  No one has responded to this ride yet.
                </p>
              ) : (
                <>
                  <p style={{ fontSize: '0.85rem', color: '#475569', marginTop: 0 }}>
                    Only you and your matched participant(s) can view these contact details:
                  </p>
                  {contact.responders.map((responder) => (
                    <ContactPersonCard
                      key={responder.id}
                      person={responder}
                      roleLabel={post.postType === 'offer' ? 'Passenger' : 'Driver'}
                    />
                  ))}
                </>
              )
            ) : (
              <>
                <p style={{ fontSize: '0.85rem', color: '#475569', marginTop: 0 }}>
                  Shared exclusively between you and the ride author:
                </p>
                <ContactPersonCard
                  person={contact.author}
                  roleLabel={post.postType === 'offer' ? 'Driver (Author)' : 'Passenger (Author)'}
                />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
