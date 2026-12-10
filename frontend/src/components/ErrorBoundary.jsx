import { Component } from "react";
import { IconAlert } from "./Icons";

// Filet de sécurité : si un écran plante (donnée inattendue, bug), on affiche
// un message avec un bouton pour repartir de l'accueil, au lieu d'une page
// blanche qui obligerait à tuer l'application.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, resetKey: 0 };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Erreur d'affichage SafeRoute :", error, info?.componentStack);
  }

  handleReset = () => {
    this.setState((s) => ({ error: null, resetKey: s.resetKey + 1 }));
  };

  render() {
    if (this.state.error) {
      return (
        <div className="screen crash">
          <div className="crash-card">
            <IconAlert size={40} />
            <h2>Oups, quelque chose s&apos;est mal passé.</h2>
            <p>L&apos;écran a rencontré une erreur inattendue.</p>
            <button type="button" className="btn btn-primary btn-block" onClick={this.handleReset}>
              Revenir à l&apos;accueil
            </button>
          </div>
        </div>
      );
    }
    // La clé change à chaque réinitialisation : les écrans repartent de zéro.
    return (
      <div key={this.state.resetKey} className="app-root">
        {this.props.children}
      </div>
    );
  }
}
