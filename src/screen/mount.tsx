import { render } from "preact";
import "./screen.css";
import { ScreenApp } from "./ScreenApp";

export function mount(root: HTMLElement): void {
  root.classList.add("fullscreen");
  render(<ScreenApp />, root);
}
