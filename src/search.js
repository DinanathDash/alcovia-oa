// Keyword search over a couple of dozen FAQs. An entry is returned only if it
// covers most of what was asked. Words that appear in no FAQ count heavily
// against every entry, so an off-topic question gets no result rather than the
// closest one.

const MIN_SCORE = 0.6;
const ANSWER_ONLY_WEIGHT = 0.5;
const MAX_RESULTS = 3;

const STOPWORDS = new Set((
  'a an the is are was be am do does did can could will would should may i me my we our us you your they their '
  + 'he she him her his it its this that these those there to of for in on at by with from about and or if so as '
  + 'how what when where who whom which why many much often get gets got have has had need want know tell please '
  + 'happen happens any some not no one s t back over during see kid child children son daughter'
).split(' '));

// Different words parents and teens use for the words the FAQs use.
const SYNONYMS = {
  move: 'reschedule', shift: 'reschedule', postpone: 'reschedule',
  money: 'refund', reimbursement: 'refund',
  pay: 'payment', paying: 'payment', paid: 'payment',
  length: 'long', duration: 'long',
  program: 'programme', brother: 'sibling', sister: 'sibling',
  college: 'university', holiday: 'break', vacation: 'break', freeze: 'pause',
  install: 'download', reach: 'contact', message: 'contact',
  skip: 'miss', class: 'session', instalment: 'payment', installment: 'payment',
  timing: 'hours', time: 'hours', exams: 'exam',
};

// Words that a FAQ can use in passing but that, in a question, ask about the
// caller's own schedule ("when is my next session?"). They never count as a match.
const NEVER_MATCH = ['next'];

// A FAQ about changing a mentor does not answer a question about changing a coach.
const PEOPLE = ['mentor', 'coach'];

// These words are all over the FAQs. On their own they name a topic, not a
// question: "when is my session" and "how much is the programme" must not be
// answered with whatever happens to mention it. "What is the programme?" is the
// one plain question they can still ask.
const GENERIC = ['session', 'mentor', 'coach', 'programme'];
const DEFINITION = /^\s*what(\s+is|'s)\s+(an?|the)(\s+(mentor|coach|session|programme|program))+[\s?.]*$/i;

// Crude suffix stripping (plural, then -ing/-ed, then a final e). It only needs
// to treat queries and FAQs the same way.
const stem = (word) => (word.length > 3
  ? word.replace(/(?<!s)s$/, '').replace(/(ing|ed)$/, '').replace(/e$/, '')
  : word);

const synonyms = new Map(Object.entries(SYNONYMS).map(([from, to]) => [stem(from), stem(to)]));

function terms(text) {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return new Set(words
    .filter((word) => !STOPWORDS.has(word))
    .map(stem)
    .map((word) => synonyms.get(word) ?? word));
}

export function searchFaqs(faqs, query) {
  const unmatched = NEVER_MATCH.map(stem);
  const without = (set) => new Set([...set].filter((term) => !unmatched.includes(term)));
  const docs = faqs.map((faq) => ({ faq, question: without(terms(faq.question)), answer: without(terms(faq.answer)) }));
  const asked = [...terms(query)];
  const generic = GENERIC.map(stem);
  if (asked.every((term) => generic.includes(term)) && !DEFINITION.test(query)) return [];
  const people = PEOPLE.map(stem);
  const wrongPerson = (question) => people.some((person) => question.has(person)
    && !asked.includes(person) && people.some((other) => asked.includes(other)));

  // Rare words say more about the topic than common ones such as "session".
  const weight = (term) => {
    const count = docs.filter((d) => d.question.has(term) || d.answer.has(term)).length;
    return Math.log(1 + docs.length / Math.max(count, 0.5));
  };
  const total = asked.reduce((sum, term) => sum + weight(term), 0);

  return docs
    .filter(({ question }) => !wrongPerson(question))
    .map(({ faq, question, answer }) => {
      const matched = asked.reduce((sum, term) => {
        if (question.has(term)) return sum + weight(term);
        if (answer.has(term)) return sum + weight(term) * ANSWER_ONLY_WEIGHT;
        return sum;
      }, 0);
      return { faq, score: total ? matched / total : 0 };
    })
    .filter(({ score }) => score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.faq.faq_id.localeCompare(b.faq.faq_id))
    .slice(0, MAX_RESULTS)
    .map(({ faq }) => faq);
}
