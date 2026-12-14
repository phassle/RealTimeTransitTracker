export async function downloadPhrasingModel() {
  const response = await fetch('/models/sv-phrasing.json', {
    cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('Model unavailable');
  const model = await response.json();
  if (!Array.isArray(model) || !model.length || model.length > 64 ||
      !model.every(row => Array.isArray(row) && row.length === 2 &&
        row.every(value => typeof value === 'string' && value.length <= 180))) {
    return { status: 'invalid' };
  }
  return { status: 'ready', model };
}

function trigrams(text) {
  const normalized = text.toLowerCase().trim().replace(/\?$/, '').replace(/\s+/g, ' ');
  const features = new Set();
  for (let i = 0; i + 3 <= normalized.length; i++) features.add(normalized.slice(i, i + 3));
  return features;
}

// One-nearest-neighbour classifier, with Jaccard similarity on character trigrams.
// Only the question participates; the model never receives the evidence.
function predict(model, question) {
  const input = trigrams(question);
  let best = 0;
  let prediction;
  for (const [example, label] of model) {
    const features = trigrams(example);
    let common = 0;
    for (const feature of features) if (input.has(feature)) common++;
    const score = common / (features.size + input.size - common);
    if (score > best) {
      best = score;
      prediction = label;
    }
  }
  return prediction;
}

export function localPhrasing(model, question, facts, time) {
  const { topic, total, inside, startedAt, referenceTime } = facts;
  const label = predict(model, question);
  if (topic === 'vehicles' && label === 'list') return `Se underlaget för samtliga ${total} berörda fordon.`;
  if (topic === 'vehicles' && label === 'count') return `${total} fordon ingår i händelsen.`;
  if (topic === 'area' && (label === 'count' || label === 'list')) {
    if (inside == null) return 'Det går inte att avgöra vilka fordon som fanns inom området.';
    return label === 'count' ? `${inside} av ${total} berörda fordon observerades inom området.`
      : `Se observationerna märkta ”inom området” (${inside} fordon).`;
  }
  if (topic === 'place' && label === 'summary') return `Vid vald tid berördes ${total} fordon av händelsen.`;
  if (topic === 'start' && label === 'start') return `Enligt underlaget startade händelsen kl. ${time(startedAt)}.`;
  if (topic === 'time' && label === 'clock') return `Underlaget gäller kl. ${time(referenceTime)}.`;
  return null;
}
