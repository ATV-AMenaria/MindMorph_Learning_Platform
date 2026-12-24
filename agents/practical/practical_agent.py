# finds github public projects based on assigned task from scout agent 

import logging
import sys
import os
from typing import Optional

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(PROJECT_ROOT)

logger = logging.getLogger(__name__)


from config import llm
from prompts.practical_prompt import PRACTICAL_SYSTEM_PROMPT
from prompts.prompt_registry_wrapper_method import setup_agent_prompt



def _compact_github_repos(github_repos, max_items: int = 5, max_chars: int = 3000) -> str:
    """Extract concise repo metadata from raw MCP search results so prompts stay within TPM bounds."""
    if not github_repos:
        return ""
    import json
    items = []
    if isinstance(github_repos, list):
        for chunk in github_repos:
            if isinstance(chunk, dict) and isinstance(chunk.get("text"), str):
                try:
                    parsed = json.loads(chunk["text"])
                    if isinstance(parsed, dict) and isinstance(parsed.get("items"), list):
                        items.extend(parsed["items"])
                        continue
                except Exception:
                    pass
            elif isinstance(chunk, dict) and "full_name" in chunk:
                items.append(chunk)
    lines = []
    for repo in items[:max_items]:
        if not isinstance(repo, dict):
            continue
        name = repo.get("full_name") or repo.get("name") or ""
        url = repo.get("html_url") or ""
        stars = repo.get("stargazers_count")
        lang = repo.get("language") or ""
        desc = " ".join(str(repo.get("description") or "").split())[:220]
        meta = ", ".join(p for p in (f"{stars}★" if stars is not None else "", lang) if p)
        entry = f"- {name}" + (f" ({meta})" if meta else "") + (f" — {url}" if url else "")
        if desc:
            entry += f": {desc}"
        lines.append(entry)
    if lines:
        return "\n".join(lines)[:max_chars]
    return str(github_repos)[:max_chars]


class PracticalAgent:
    '''Practical agent that provides hands-on exercises and practical applications to help users solidify their understanding of concepts.'''
    
    def __init__(self, push_to_langsmith: bool = False):
        self.llm = llm
        self.chat_prompt = setup_agent_prompt(
            system_prompt= PRACTICAL_SYSTEM_PROMPT,
            agent_descriptions="Practical Agent: Provides hands-on exercises and practical applications to help users solidify their understanding of concepts.",
            human_template="User Query: {user_query}",
            push_to_langsmith=push_to_langsmith,
            prompt_identifier="practical_agent_system_prompt",
            description="Prompt used by the Practical Agent to provide hands-on exercises and practical applications.",
            tags=["practical", "hands-on", "agent"]
        )


    def provide_practical_advice(self, user_query:str, github_repos=None):
        '''Provides practical advice based on the user query.

        Args:
            user_query: The practical-learning query.
            github_repos: Optional real GitHub repository search results to ground
                the advice in concrete open-source projects. When provided, they are
                appended to the query so the LLM can reference real projects.
        '''

        # Input validation
        if not user_query or not isinstance(user_query, str):
                raise ValueError("User query must be a non-empty string")

        user_query = user_query.strip()
        if len(user_query) == 0:
                raise ValueError("User query cannot be empty after stripping whitespace")

        if github_repos:
            compact_repos = _compact_github_repos(github_repos)
            if compact_repos:
                user_query = (
                    f"{user_query}\n\n"
                    f"Ground your practical advice in these real GitHub projects where relevant:\n"
                    f"{compact_repos}"
                )

        logger.info("Practical: providing advice (grounded=%s)", bool(github_repos))

        try:
             chat_prompt = self.chat_prompt.format_messages(user_query=user_query)
             response = self.llm.invoke(chat_prompt)
             return response
        except Exception:
                logger.exception("Practical: error providing advice")
                return None



