interface HeroProps {
  title: string;
  subtitle: string;
}

export default function Hero({ title, subtitle }: HeroProps) {
  return (
    <section class="hero">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </section>
  );
}
