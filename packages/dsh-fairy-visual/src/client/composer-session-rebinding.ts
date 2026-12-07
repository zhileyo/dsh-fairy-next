import clientModule0 from './dom-adapter';
const {
  conversation,
  composerSeat,
  composerCard,
  anyPhase,
  conversationScrolls,
} = clientModule0;

function createComposerSessionResolver(documentRef = document) {
  const resolve = () => {
    const currentConversation = conversation(documentRef);
    const currentSeat = composerSeat(currentConversation);
    const currentCard = composerCard(currentSeat);
    const currentSurface = anyPhase(currentConversation) || conversationScrolls(currentConversation)[0] || null;
    return { conversation: currentConversation, seat: currentSeat, card: currentCard, surface: currentSurface };
  };

  return { resolve };
}

export default { createComposerSessionResolver };
