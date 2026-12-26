'use client';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import {
  delegationOf,
  districtsOf,
  gapsIn,
  placeOfZip,
  readZip,
  restoreDelegation,
  sameMembers,
  seatName,
  senatorsOf,
  statesOf,
} from '@/lib/finder/delegation';
import { congressOn } from '@/lib/finder/lookup';
import { fetchText, ZIP_FILE } from '@/lib/finder/mount';
import { placeName } from '@/lib/finder/places';
import {
  forgetSaved,
  isDelegationEvent,
  readSaved,
  type SavedDelegation,
  writeSaved,
} from '@/lib/finder/saved-delegation';
import { congressName } from '@/lib/vote-record';
import type { Member } from './types';

interface Props {
  congress: number;
  members: Member[];
  selected: Member[];
  onSelect: (members: Member[]) => void;
}

const slugsOf = (members: Member[]) => members.map((m) => m.slug);

/** Picks a reader's senators and House member. Nothing typed or chosen here leaves the device. */
export function Delegation({ members, selected, onSelect, congress }: Props) {
  const [saved, setSaved] = useState<SavedDelegation | null>(null);
  const [changing, setChanging] = useState(false);
  const [message, setMessage] = useState('');
  const restored = useRef<number | null>(null);
  const deviceCongress = congressOn(new Date());
  const root = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLHeadingElement>(null);
  // Set by a press, never by a restore, so opening the page does not move the reader's focus.
  const moveFocus = useRef(false);

  useEffect(() => {
    if (members.length === 0 || restored.current === congress) return;
    restored.current = congress;
    const choice = readSaved();
    setSaved(choice);
    if (!choice) return;
    const result = restoreDelegation(members, choice, congress, deviceCongress);
    onSelect(result.members);
    setMessage(result.message);
  }, [members, congress, deviceCongress, onSelect]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (!isDelegationEvent(event)) return;
      const choice = readSaved();
      setSaved(choice);
      if (!choice && saved && sameMembers(saved.slugs, slugsOf(selected))) {
        onSelect([]);
        setChanging(false);
      }
      setMessage(
        choice
          ? 'Saved members changed in another tab. Reload to check them.'
          : 'Saved members were cleared in another tab.',
      );
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [saved, selected, onSelect]);
  const picking = changing || selected.length === 0;
  // Focus on the next render after a user action, even if the same members were chosen.
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (picking) root.current?.querySelector('input')?.focus();
    else summary.current?.focus();
  });

  const choose = (found: Member[]) => {
    moveFocus.current = true;
    setMessage('');
    setChanging(false);
    onSelect(found);
  };
  const save = () => {
    const slugs = slugsOf(selected);
    if (writeSaved(slugs, congress)) {
      setSaved({ congress, slugs });
      setMessage(`Saved ${slugs.length} for the ${congressName(congress)} in this browser.`);
    } else
      setMessage(
        'This browser did not allow saving. Your members stay chosen until you leave this page.',
      );
  };
  const forget = () => {
    const forgotten = saved === null || forgetSaved();
    if (forgotten) setSaved(null);
    moveFocus.current = selected.length > 0;
    setChanging(false);
    onSelect([]);
    if (!forgotten)
      setMessage(
        'This browser did not allow the saved members to be removed. Clear this site’s data in your browser settings.',
      );
    else setMessage(saved ? 'Forgotten. Saved members were removed from this browser.' : '');
  };

  return (
    <div ref={root}>
      {deviceCongress !== congress && (
        <p className="mb-3 font-semibold">
          This copy covers the {congressName(congress)}. Your device date falls in the{' '}
          {congressName(deviceCongress)}. These members and districts may be out of date.
        </p>
      )}
      {selected.length > 0 && (
        <div>
          <h2 ref={summary} tabIndex={-1} className="subsection-title">
            Your members of Congress
          </h2>
          <ul className="mt-2 border-y border-rule">
            {selected.map((member) => (
              <li
                key={member.slug}
                className="flex flex-wrap justify-between gap-x-4 border-b border-rule py-2 last:border-b-0"
              >
                <span className="font-semibold">{member.name}</span>
                <span className="text-ink-2">{seatName(member)}</span>
              </li>
            ))}
          </ul>
          {gapsIn(selected).map((gap) => (
            <p key={gap} className="mt-2 text-sm text-ink-2">
              {gap}
            </p>
          ))}
        </div>
      )}
      {picking && <Picker key={congress} congress={congress} members={members} onChoose={choose} />}
      <Actions
        selected={selected}
        saved={saved?.congress === congress ? saved.slugs : saved ? [] : null}
        changing={changing}
        onSave={save}
        onForget={forget}
        onChange={() => {
          moveFocus.current = !changing;
          setChanging(!changing);
        }}
      />
      <div role="status" className="finder-status">
        {message && <p>{message}</p>}
      </div>
    </div>
  );
}

function Actions({
  selected,
  saved,
  changing,
  onSave,
  onForget,
  onChange,
}: {
  selected: Member[];
  saved: string[] | null;
  changing: boolean;
  onSave: () => void;
  onForget: () => void;
  onChange: () => void;
}) {
  const chosen = selected.length > 0;
  if (!chosen && !saved) return null;
  const isSaved = saved !== null && sameMembers(saved, slugsOf(selected));
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-2">
        {chosen && !isSaved && (
          <button type="button" className="btn btn-primary" onClick={onSave}>
            {saved ? 'Save these instead' : 'Save on this device'}
          </button>
        )}
        {chosen && (
          <button
            type="button"
            className="btn btn-secondary"
            aria-expanded={changing}
            onClick={onChange}
          >
            {changing ? 'Keep these members' : 'Change'}
          </button>
        )}
        <button type="button" className="btn btn-secondary" onClick={onForget}>
          {saved ? 'Forget saved members' : 'Clear'}
        </button>
      </div>
      {chosen && !isSaved && (
        <p className="mt-2 text-sm text-ink-2">
          Saving keeps member IDs and the Congress number in this browser. Anyone using it can see
          them. Your ZIP code stays private.
        </p>
      )}
    </>
  );
}

function Picker({
  congress,
  members,
  onChoose,
}: {
  members: Member[];
  congress: number;
  onChoose: (members: Member[]) => void;
}) {
  const id = useId();
  const [zip, setZip] = useState('');
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [help, setHelp] = useState('');
  const [split, setSplit] = useState<string[]>([]);
  // Only the newest request may answer; anything chosen or typed meanwhile retires it.
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );

  const explain = (text: string, ids: string[] = []) => {
    setHelp(text);
    setSplit(ids);
  };
  const retire = () => {
    request.current++;
    setBusy(false);
    setInvalid(false);
    explain('');
  };
  const choosePlace = (place: string) => {
    retire();
    const found = delegationOf(members, place);
    if (found.length > 0) onChoose(found);
    else explain(`No member of Congress is on file for ${placeName(place)}.`);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    retire();
    const code = readZip(zip);
    if (!code) {
      setInvalid(true);
      explain('A ZIP code has five digits, such as 53703.');
      return;
    }
    const mine = request.current;
    setBusy(true);
    // The whole file, so the ZIP code is never part of a request.
    const file = await fetchText(ZIP_FILE).catch(() => null);
    if (mine !== request.current) return;
    setBusy(false);
    const answer = placeOfZip(file, code, congress);
    if (answer.kind === 'place') choosePlace(answer.id);
    else explain(answer.text, answer.kind === 'split' ? answer.ids : []);
  };

  if (members.length === 0)
    return (
      <p className="text-ink-2">
        The list of members is not available right now. Reload the page to try again.
      </p>
    );
  return (
    <div className="mt-4 first:mt-0">
      <form onSubmit={submit} autoComplete="off" noValidate>
        <label htmlFor={`${id}-zip`} className="block font-semibold">
          Your ZIP code
        </label>
        <div className="finder-box mt-2 max-w-md">
          <input
            id={`${id}-zip`}
            type="text"
            inputMode="numeric"
            className="field"
            autoComplete="off"
            maxLength={10}
            value={zip}
            onChange={(event) => {
              setZip(event.target.value);
              retire();
            }}
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-status ${id}-privacy`}
          />
          <button type="submit" className="btn btn-primary">
            {busy ? 'Looking…' : 'Find my members'}
          </button>
        </div>
      </form>
      <div id={`${id}-status`} role="status" className="finder-status">
        {help && <p>{help}</p>}
        {split.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {split.map((place) => (
              <button
                key={place}
                type="button"
                className="btn btn-secondary"
                onClick={() => choosePlace(place)}
              >
                {placeName(place)}
              </button>
            ))}
          </div>
        )}
      </div>
      <p id={`${id}-privacy`} className="mt-2 text-sm text-ink-2">
        Your ZIP code is checked on this device and never sent.
      </p>
      <ManualChoice members={members} onPlace={choosePlace} onChoose={onChoose} />
    </div>
  );
}

const SENATORS_ONLY = 'senators';

function ManualChoice({
  members,
  onPlace,
  onChoose,
}: {
  members: Member[];
  onPlace: (id: string) => void;
  onChoose: (members: Member[]) => void;
}) {
  const id = useId();
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const districts = districtsOf(members, state);
  const senators = senatorsOf(members, state);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (district === SENATORS_ONLY) onChoose(senators);
    else onPlace(district ? `${state.toLowerCase()}-${district}` : state.toLowerCase());
  };

  return (
    <form onSubmit={submit} autoComplete="off" className="mt-4 border-t border-rule pt-4">
      <fieldset>
        <legend className="float-left mb-2 w-full font-semibold">
          Or choose your state and district
        </legend>
        <div className="clear-both flex flex-wrap items-end gap-2">
          <label htmlFor={`${id}-state`} className="w-full text-sm sm:w-auto">
            State or territory
            <select
              id={`${id}-state`}
              required
              className="field mt-1 block w-full"
              value={state}
              onChange={(event) => {
                setState(event.target.value);
                setDistrict('');
              }}
            >
              <option value="">Choose a state</option>
              {statesOf(members).map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {districts.length > 0 && (
            <label htmlFor={`${id}-district`} className="w-full text-sm sm:w-auto">
              House district
              <select
                id={`${id}-district`}
                required
                className="field mt-1 block w-full"
                value={district}
                onChange={(event) => setDistrict(event.target.value)}
              >
                <option value="">Choose a district</option>
                {districts.map((number) => (
                  <option key={number} value={number}>
                    District {number}
                  </option>
                ))}
                {senators.length > 0 && (
                  <option value={SENATORS_ONLY}>Not listed: senators only</option>
                )}
              </select>
            </label>
          )}
          <button type="submit" className="btn btn-secondary w-full sm:w-auto">
            Show these members
          </button>
        </div>
      </fieldset>
    </form>
  );
}
