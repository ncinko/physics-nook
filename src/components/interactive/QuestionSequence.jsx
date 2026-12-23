import React, { useState } from 'react';
import MathText from './MathText.jsx';
import NumericQuestion from './NumericQuestion.jsx';
import './QuestionSequence.css';

/**
 * Questions answered one at a time. Each has `options` to choose from, or an
 * `answer` ({ value, unit, tolerance, mistakes }) to type, with an `explanation`.
 */
export default function QuestionSequence({ questions = [], eyebrow = 'Concept Checkpoint' }) {
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selectedOptionId, setSelectedOptionId] = useState(null);
  const [numericSolved, setNumericSolved] = useState(false);

  const currentQuestion = questions[questionIndex] ?? null;
  const selectedOption = currentQuestion?.options?.find((option) => option.id === selectedOptionId) ?? null;
  const isCorrect = Boolean(selectedOption?.isCorrect);
  const canContinue = (isCorrect || numericSolved) && questionIndex < questions.length - 1;

  if (!currentQuestion) {
    return null;
  }

  const handleNext = () => {
    setQuestionIndex((index) => index + 1);
    setSelectedOptionId(null);
    setNumericSolved(false);
  };

  return (
    <section className="checkpoint text-column not-prose my-12 border-t border-[var(--grid-line)] pt-6 text-[color:var(--text-primary)]">
      <p className="type-label mb-4 flex items-baseline gap-3 text-[var(--accent-blue)]">
        {eyebrow}
        {questions.length > 1 && (
          <span className="text-[var(--text-muted)]">
            {questionIndex + 1} of {questions.length}
          </span>
        )}
      </p>

      <div className="type-title mb-5">
        <MathText>{currentQuestion.question}</MathText>
      </div>

      {currentQuestion.answer ? (
        <NumericQuestion key={currentQuestion.id} question={currentQuestion} onSolved={() => setNumericSolved(true)} />
      ) : null}

      <div className="space-y-2">
        {currentQuestion.options?.map((option, index) => {
          const isSelected = option.id === selectedOptionId;
          const isSelectedCorrect = isSelected && option.isCorrect;

          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setSelectedOptionId(option.id)}
              aria-pressed={isSelected}
              data-result={isSelected ? (isSelectedCorrect ? 'correct' : 'incorrect') : undefined}
              className="checkpoint-option group flex w-full items-start gap-3 rounded-[var(--radius-control)] border p-3 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-blue)]"
            >
              <span
                className="checkpoint-letter mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border text-sm font-semibold transition-colors"
              >
                {String.fromCharCode(65 + index)}
              </span>
              <span className="flex-1 text-base leading-relaxed">
                <MathText>{option.text}</MathText>
              </span>
              {isSelected && (
                <svg
                  className="mt-1.5 h-5 w-5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  role="img"
                  aria-label={isSelectedCorrect ? 'Correct answer' : 'Incorrect answer'}
                >
                  <path d={isSelectedCorrect ? 'm5 12 4 4 10-10' : 'm6 6 12 12M6 18 18 6'} />
                </svg>
              )}
            </button>
          );
        })}
      </div>

      {canContinue && (
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={handleNext}
            className="rounded-full bg-[var(--accent-blue)] px-5 py-2 text-sm font-semibold text-[var(--on-accent)] transition-[filter] duration-200 hover:brightness-110"
          >
            Next question
          </button>
        </div>
      )}

      {selectedOption && (
        <div
          data-result={isCorrect ? 'correct' : 'incorrect'}
          className="explanation mt-5 border-l-2 pl-4"
        >
          <p className="type-label mb-1">
            Explanation
          </p>
          <div className="text-sm leading-7 text-[color:var(--text-primary)]">
            <MathText>{selectedOption.explanation}</MathText>
          </div>
        </div>
      )}
    </section>
  );
}
