#![recursion_limit = "256"]

fn main() -> anyhow::Result<()> {
    codex_build_info::initialize!();
    codex_arg0::arg0_dispatch_or_else(|paths| async move {
        if codex_tui::read_dot(paths).await.is_err() {
            anyhow::bail!("Dot unavailable. Check your local Codex login and connection.");
        }
        Ok(())
    })
}
