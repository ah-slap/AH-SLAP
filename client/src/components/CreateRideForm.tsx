import { useEffect, useState, type FormEvent } from 'react';
import {
  createRidePost,
  type CreateRidePayload,
  type RidePostDto,
  type RidePostType,
} from '../services/ridesCreateApi';

export interface CreateRideFormProps {
  communityId: number;
  onRideCreated: (createdRide: RidePostDto) => void;
  isOpen?: boolean;
  onClose?: () => void;
}

interface FieldErrors {
  origin?: string;
  destination?: string;
  departureTime?: string;
  seatsTotal?: string;
}

export default function CreateRideForm({
  communityId,
  onRideCreated,
  isOpen = true,
  onClose,
}: CreateRideFormProps) {
  const [postType, setPostType] = useState<RidePostType>('offer');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [departureTime, setDepartureTime] = useState('');
  const [seatsTotal, setSeatsTotal] = useState('1');
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !onClose) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) {
    return null;
  }

  const validate = (): { errors: FieldErrors; isoDeparture?: string; seats?: number } => {
    const errors: FieldErrors = {};

    if (!origin.trim()) {
      errors.origin = 'Origin is required';
    }

    if (!destination.trim()) {
      errors.destination = 'Destination is required';
    }

    let isoDeparture: string | undefined;
    if (!departureTime.trim()) {
      errors.departureTime = 'Departure time is required';
    } else {
      const parsedDate = new Date(departureTime);
      if (Number.isNaN(parsedDate.getTime())) {
        errors.departureTime = 'Please enter a valid departure time';
      } else if (parsedDate.getTime() <= Date.now()) {
        errors.departureTime = 'Departure time must be in the future';
      } else {
        isoDeparture = parsedDate.toISOString();
      }
    }

    const parsedSeats = Number(seatsTotal);
    let seats: number | undefined;
    if (
      !seatsTotal.trim() ||
      !Number.isInteger(parsedSeats) ||
      parsedSeats < 1
    ) {
      errors.seatsTotal = 'Seats must be a whole number of at least 1';
    } else {
      seats = parsedSeats;
    }

    return { errors, isoDeparture, seats };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    const { errors, isoDeparture, seats } = validate();
    setFieldErrors(errors);

    if (Object.keys(errors).length > 0 || !isoDeparture || seats === undefined) {
      return;
    }

    const payload: CreateRidePayload = {
      postType,
      origin: origin.trim(),
      destination: destination.trim(),
      departureTime: isoDeparture,
      seatsTotal: seats,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };

    setSubmitting(true);
    try {
      const createdRide = await createRidePost(communityId, payload);
      setOrigin('');
      setDestination('');
      setDepartureTime('');
      setSeatsTotal('1');
      setNotes('');
      setFieldErrors({});
      onRideCreated(createdRide);
      onClose?.();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to create ride post.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-ride-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose?.();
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
          maxWidth: '520px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          margin: 0,
          textAlign: 'left',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1rem',
          }}
        >
          <h2 id="create-ride-heading" style={{ margin: 0, fontSize: '1.25rem' }}>
            Post a Ride
          </h2>
          {onClose && (
            <button
              type="button"
              className="secondary-btn"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close post ride modal"
            >
              Close
            </button>
          )}
        </div>

      {submitError && (
        <div role="alert" className="error-banner">
          {submitError}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} noValidate>
        <fieldset
          style={{
            border: '1px solid #e2e8f0',
            borderRadius: '8px',
            padding: '0.65rem 0.75rem',
            margin: '0 0 1rem',
          }}
        >
          <legend
            style={{
              fontSize: '0.9rem',
              fontWeight: 600,
              color: '#334155',
              padding: '0 0.25rem',
            }}
          >
            Ride Type
          </legend>
          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                cursor: submitting ? 'not-allowed' : 'pointer',
                fontWeight: 500,
              }}
            >
              <input
                type="radio"
                name="postType"
                value="request"
                checked={postType === 'request'}
                disabled={submitting}
                onChange={() => setPostType('request')}
              />
              Request a Ride
            </label>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                cursor: submitting ? 'not-allowed' : 'pointer',
                fontWeight: 500,
              }}
            >
              <input
                type="radio"
                name="postType"
                value="offer"
                checked={postType === 'offer'}
                disabled={submitting}
                onChange={() => setPostType('offer')}
              />
              Offer a Ride
            </label>
          </div>
        </fieldset>

        <div className="form-group">
          <label htmlFor="ride-origin">Origin</label>
          <input
            id="ride-origin"
            name="origin"
            type="text"
            value={origin}
            disabled={submitting}
            className={fieldErrors.origin ? 'input-error' : undefined}
            placeholder="e.g. Haifa Hof HaCarmel"
            onChange={(e) => {
              setOrigin(e.target.value);
              if (fieldErrors.origin) {
                setFieldErrors((prev) => ({ ...prev, origin: undefined }));
              }
            }}
          />
          {fieldErrors.origin && <p className="error-text">{fieldErrors.origin}</p>}
        </div>

        <div className="form-group">
          <label htmlFor="ride-destination">Destination</label>
          <input
            id="ride-destination"
            name="destination"
            type="text"
            value={destination}
            disabled={submitting}
            className={fieldErrors.destination ? 'input-error' : undefined}
            placeholder="e.g. Technion Taub Building"
            onChange={(e) => {
              setDestination(e.target.value);
              if (fieldErrors.destination) {
                setFieldErrors((prev) => ({ ...prev, destination: undefined }));
              }
            }}
          />
          {fieldErrors.destination && (
            <p className="error-text">{fieldErrors.destination}</p>
          )}
        </div>

        <div className="form-group">
          <label htmlFor="ride-departure-time">Departure Time</label>
          <input
            id="ride-departure-time"
            name="departureTime"
            type="datetime-local"
            value={departureTime}
            disabled={submitting}
            className={fieldErrors.departureTime ? 'input-error' : undefined}
            onChange={(e) => {
              setDepartureTime(e.target.value);
              if (fieldErrors.departureTime) {
                setFieldErrors((prev) => ({ ...prev, departureTime: undefined }));
              }
            }}
          />
          {fieldErrors.departureTime && (
            <p className="error-text">{fieldErrors.departureTime}</p>
          )}
        </div>

        <div className="form-group">
          <label htmlFor="ride-seats-total">
            {postType === 'offer' ? 'Seats Available' : 'Seats Needed'}
          </label>
          <input
            id="ride-seats-total"
            name="seatsTotal"
            type="number"
            min={1}
            step={1}
            value={seatsTotal}
            disabled={submitting}
            className={fieldErrors.seatsTotal ? 'input-error' : undefined}
            onChange={(e) => {
              setSeatsTotal(e.target.value);
              if (fieldErrors.seatsTotal) {
                setFieldErrors((prev) => ({ ...prev, seatsTotal: undefined }));
              }
            }}
          />
          {fieldErrors.seatsTotal && (
            <p className="error-text">{fieldErrors.seatsTotal}</p>
          )}
        </div>

        <div className="form-group">
          <label htmlFor="ride-notes">Notes (optional)</label>
          <textarea
            id="ride-notes"
            name="notes"
            rows={2}
            value={notes}
            disabled={submitting}
            placeholder="Pickup point, luggage details, or flexible timing"
            onChange={(e) => setNotes(e.target.value)}
            style={{
              width: '100%',
              padding: '0.625rem 0.75rem',
              fontSize: '1rem',
              fontFamily: 'inherit',
              color: '#1e293b',
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              resize: 'vertical',
            }}
          />
        </div>

        <div
          style={{
            display: 'flex',
            gap: '0.75rem',
            justifyContent: 'flex-end',
            marginTop: '1rem',
          }}
        >
          {onClose && (
            <button
              type="button"
              className="secondary-btn"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            className="primary-btn"
            disabled={submitting}
            style={{ width: 'auto', marginTop: 0 }}
          >
            {submitting
              ? 'Posting...'
              : postType === 'offer'
                ? 'Post Ride Offer'
                : 'Post Ride Request'}
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}
