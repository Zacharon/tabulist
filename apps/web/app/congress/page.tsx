import { Congress } from '@/components/congress/congress';

export const metadata = {
  title: 'How did my members vote?',
  description:
    'Follow the week in Congress, look up recorded votes and compare your choices with your lawmakers.',
};

export default function CongressPage() {
  return (
    <div className="page-frame py-8">
      <Congress />
    </div>
  );
}
