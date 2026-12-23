import React, { useId, useState } from 'react';
import { checkNumericAnswer } from '../../lib/shared/numericAnswer';
import { Button } from '../shared/InlineControls';
import MathText from './MathText.jsx';

// Something about the way the answer is written, so it does not count as a try.
const FORMAT_PROBLEMS = ['empty', 'unreadable', 'missing-unit', 'unknown-unit'];

/** A typed answer, checked with its unit. After one wrong try the solution is on offer. */
export default function NumericQuestion({ question, onSolved }) {
  const [text, setText] = useState('');
  const [check, setCheck] = useState(null);
  const [tries, setTries] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const inputId = useId();

  const { answer, explanation } = question;
  const correct = check?.status === 'correct';
  const finished = correct || revealed;
  const wrong = check && !correct && !FORMAT_PROBLEMS.includes(check.status);

  const submit = (event) => {
    event.preventDefault();
    const result = checkNumericAnswer(text, answer);
    setCheck(result);
    if (result.status === 'correct') onSolved();
    else if (!FORMAT_PROBLEMS.includes(result.status)) setTries((count) => count + 1);
  };

  const reveal = () => {
    setRevealed(true);
    onSolved();
  };

  return (
    <>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-3">
        <label htmlFor={inputId} className="text-base">
          {answer.unit ? 'Your answer, with its unit' : 'Your answer'}
        </label>
        <input
          id={inputId}
          type="text"
          value={text}
          readOnly={finished}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={wrong ? true : undefined}
          data-result={correct ? 'correct' : wrong ? 'incorrect' : undefined}
          onChange={(event) => {
            setText(event.target.value);
            setCheck(null);
          }}
          className="checkpoint-option w-44 rounded-[var(--radius-control)] border px-3 py-2 text-base tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-blue)]"
        />
        {finished ? null : <Button type="submit">Check</Button>}
        {tries > 0 && !finished ? (
          <Button type="button" variant="secondary" onClick={reveal}>Show solution</Button>
        ) : null}
      </form>

      <div role="status">
        {finished ? (
          <div data-result="correct" className="explanation mt-5 border-l-2 pl-4">
            <p className="type-label mb-1">{correct ? 'Correct' : 'Solution'}</p>
            <div className="text-sm leading-7"><MathText>{explanation}</MathText></div>
          </div>
        ) : check ? (
          <p className="mt-4 mb-0 text-sm leading-7"><MathText>{check.message}</MathText></p>
        ) : null}
      </div>
    </>
  );
}
