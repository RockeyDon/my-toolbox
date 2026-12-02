#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent_search;
mod model_client;
mod prompt_debug;
mod quick_commands;
mod task_list;
mod theme;

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            theme::setup(app)?;
            quick_commands::setup(app)?;
            prompt_debug::setup(app)?;
            task_list::setup(app)?;
            agent_search::setup(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            theme::theme_load,
            theme::theme_save,
            agent_search::search_run,
            agent_search::search_export_markdown,
            agent_search::search_open_url,
            agent_search::search_stop,
            agent_search::search_load_config,
            agent_search::search_save_config,
            agent_search::search_list_official,
            agent_search::search_save_official,
            agent_search::search_delete_official,
            agent_search::search_list_blacklist,
            agent_search::search_save_blacklist,
            agent_search::search_delete_blacklist,
            quick_commands::qc_load,
            quick_commands::qc_update,
            quick_commands::qc_scan,
            quick_commands::qc_pick_shell,
            quick_commands::qc_create_tab,
            quick_commands::qc_submit,
            quick_commands::qc_delete_queue,
            quick_commands::qc_interrupt,
            quick_commands::qc_close_tab,
            prompt_debug::pd_load,
            prompt_debug::pd_save,
            prompt_debug::pd_run,
            prompt_debug::pd_stop,
            task_list::tl_load,
            task_list::tl_mutate,
            task_list::tl_load_config,
            task_list::tl_save_config,
            task_list::tl_search,
            task_list::tl_recognize_line,
            task_list::tl_recognize_capture,
            task_list::tl_confirm_capture,
            task_list::tl_cancel_capture,
        ])
        .on_window_event(quick_commands::on_window_event)
        .build(tauri::generate_context!())
        .expect("工具箱启动失败");
    app.run(|app, event| quick_commands::on_run_event(app, &event));
}
