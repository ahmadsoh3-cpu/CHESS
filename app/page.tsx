import PlayWithAhmad from "./components/PlayWithAhmad";

export default function Home() {
  return (
    <main
      style={{
        minHeight: "100vh",
        padding: 24,
        display: "grid",
        placeItems: "center",
        background:
          "radial-gradient(1200px 600px at 20% 10%, rgba(99,102,241,0.35), transparent 60%), radial-gradient(900px 500px at 80% 30%, rgba(34,197,94,0.25), transparent 55%), radial-gradient(700px 500px at 50% 95%, rgba(244,63,94,0.18), transparent 60%), #05060a",
        color: "white",
      }}
    >
      <div
        style={{
          width: "min(1100px, 100%)",
          display: "grid",
          gap: 18,
          gridTemplateColumns: "1fr",
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontSize: 42, fontWeight: 800, letterSpacing: -1 }}>
              Play with Ahmad
            </div>
            <div style={{ opacity: 0.8, marginTop: 6, maxWidth: 720 }}>
              Try your best and fail.
              Share the screenshot with me if you win. Mail me at Ahmedsoh3@gmail.com 
            </div>
          </div>

          <div
            style={{
              padding: "10px 12px",
              borderRadius: 14,
              border: "1px solid rgba(255,255,255,0.16)",
              background: "rgba(255,255,255,0.06)",
              fontSize: 12,
              opacity: 0.9,
            }}
          >
            Ahmad's Bot 
          </div>
        </header>

        <section
          style={{
            display: "grid",
            gridTemplateColumns: "1fr",
            gap: 18,
            alignItems: "start",
          }}
        >
          <div
            style={{
              padding: 18,
              borderRadius: 18,
              border: "1px solid rgba(255,255,255,0.14)",
              background: "rgba(255,255,255,0.06)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
              justifySelf: "center",
            }}
          >
            <PlayWithAhmad />
          </div>

          <div
            style={{
              display: "grid",
              gap: 10,
              opacity: 0.8,
              fontSize: 13,
              justifySelf: "center",
              textAlign: "center",
              maxWidth: 720,
            }}
          >
            <div>
              Tip: You can drag pieces or tap a piece then tap its destination.
            </div>
            <div>
              GoodLuck Looosers!!!!.
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
