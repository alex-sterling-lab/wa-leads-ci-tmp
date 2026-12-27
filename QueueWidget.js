// Виджет iPhone: только числа, без имён (виден и на экране блокировки).
import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle } from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';

const QueueWidget = (p, env) => {
  'widget';
  const n = (v) => (typeof v === 'number' ? String(v) : '—');
  if (env.widgetFamily === 'accessoryRectangular') {
    return (
      <VStack alignment="leading">
        <Text modifiers={[font({ size: 15, weight: 'bold' })]}>Ждут: {n(p.waiting)}</Text>
        <Text modifiers={[font({ size: 13 })]}>Горячих: {n(p.hot)}</Text>
      </VStack>
    );
  }
  return (
    <VStack alignment="leading" spacing={4}>
      <Text modifiers={[font({ size: 13, weight: 'semibold' })]}>Лиды WA</Text>
      <Spacer />
      <HStack>
        <Text modifiers={[font({ size: 40, weight: 'bold' })]}>{n(p.waiting)}</Text>
        <Spacer />
      </HStack>
      <Text modifiers={[font({ size: 13 })]}>ждут ответа</Text>
      <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle('#B23A00')]}>горячих: {n(p.hot)}</Text>
      <Text modifiers={[font({ size: 11 }), foregroundStyle('#777777')]}>на {p.at || '—'}</Text>
    </VStack>
  );
};

export default createWidget('QueueWidget', QueueWidget);
