import { render } from "preact";
import "./join.css";
import { JoinApp } from "./JoinApp";

export function mount(root: HTMLElement): void {
  render(<JoinApp />, root);
}
