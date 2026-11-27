use super::config::ModelConfig;
use crate::model_client::protocol::Request;

pub fn build_request(model: &ModelConfig, system: &str, user: &str) -> Request {
    crate::model_client::protocol::build_request(&model.profile(), system, user)
}
