import * as stylex from "@stylexjs/stylex";
import { createFileRoute, Link } from "@tanstack/react-router";
import { styles } from "../styles";

export const Route = createFileRoute("/")({ component: Overview });

function Overview() {
  return (
    <>
      <h1>Spare Key</h1>
      <p>Browse furnished apartments and their reservations.</p>
      <Link to="/units">Browse units</Link>
      <img
        {...stylex.props(styles.image)}
        fetchPriority="high"
        src="/overview.png"
        width="128"
        height="128"
        alt=""
      />
    </>
  );
}
