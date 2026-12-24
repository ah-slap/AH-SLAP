import { useState, type FormEvent } from 'react';
import {
  createRidePost,
  type CreateRidePayload,
  type RidePostDto,
  type RidePostType,
} from '../services/ridesCreateApi';

export interface CreateRideFormProps {
  communityId: number;
  onRideCreated: (createdRide: RidePostDto) => void;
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
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to create ride post.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="create-ride-heading"
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid #d9e2ec',
        borderRadius: '8px',
        padding: '1rem',
        marginBottom: '1.25rem',
        textAlign: 'left',
      }}
    >
      <h2 id="create-ride-heading" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>
        Post a Ride
      </h2>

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

        <button type="submit" className="primary-btn" disabled={submitting}>
          {submitting
            ? 'Posting...'
            : postType === 'offer'
              ? 'Post Ride Offer'
              : 'Post Ride Request'}
        </button>
      </form>
    </section>
  );
}
